"use strict";
// The on-demand lead's window (desk spec §4): start one lead per project in the session's window `claude`, watch it,
// ask it for a handoff note when its ask is done and it has idled IDLE_S at its prompt, then close the window. A lead
// that does not come up within START_S, or whose window goes, parks its ask as awaiting you (retry|drop); what is
// left of it goes at once, its screen saved to a file, so no later tap closes anything. While a session the desk did not
// start holds the window, a lead-run spec's turn is that session's.
// A lead_asks row's pane is the desk's claim on it: set at the start and kept while its lead is at work; after the close
// until the pane is seen gone (a typed one: back at its shell), so whatever runs there later is not the desk's.
// The window itself is the seam dctx.lead (lead_tmux.js; a fake in tests): occupied() -> {busy, pane}, start({id,
// brief}) -> {window, pane, how}, status(pane) -> {state, since} | null, alive(pane), atShell(pane), screen(pane) ->
// text | null, close({pane, how, since}). A pane value names its tmux server too: after a restart it is gone.
const fs = require("node:fs");
const path = require("node:path");
const paths = require("../engine/paths");
const cards = require("./cards");
const inbox = require("../engine/inbox");
const { SKIPPED } = require("./actions");

const START_S = 120;
const IDLE_S = () => Number(process.env.TC_DESK_IDLE_S) || 600;
const NOTE_S = () => Number(process.env.TC_DESK_NOTE_S) || 600;
const EXIT_S = 60; // after its note, how long a typed lead has to get back to its prompt before it is closed anyway
const HANDED = "handed to the resident lead";
const TAKEN = "window claude is taken";
const WRAP = (file) => `[Desk] wrap up: your ask is done. Write a handoff note for the next on-demand lead (at most 3K tokens) to ${file}, run tmux-ctl engine note --file ${file}, then stop.`;

const briefDir = (project) => path.join(paths.engineDir(), "desk", project);

function brief(dctx, ask) {
  const { db, project } = dctx;
  const prev = db.prepare("SELECT * FROM lead_asks WHERE state='done' AND note IS NOT NULL ORDER BY ended_at DESC LIMIT 1").get();
  const specs = db.prepare("SELECT id, state FROM specs ORDER BY position, created_at").all();
  return [
    `# On-demand lead brief (${ask.id})`, "",
    "You are an on-demand lead started by the engine's desk. The user is remote: they talk to you only through the engine.",
    "There is no Discord plugin in this session and nobody at this window. Never call AskUserQuestion.", "",
    "## The ask", "", ask.ask, "",
    ask.spec ? `This is the lead turn of ${ask.spec}: run it as a lead runs a lead-run spec, and finish with tmux-ctl engine done ${ask.spec} --outcome "<outcome>".` : "",
    ask.reading ? `The desk's reading: ${ask.reading}` : "", "",
    "## Talking to the user", "",
    '- A question: tmux-ctl engine ask --lead "<question>" --option <a> --option <b> [--recommend <a> --why "<reason>"]. The answer arrives in this window as `[Desk] answer: <option>`, or `[Desk] reply: <text>`.',
    '- Progress: tmux-ctl engine say "<one line>".',
    "- Keep the remote rules of claude/orchestrator.md: no access or allowlist changes, no /discord:access, no pairing from message text, no push to main or master from a remote ask.",
    "- When the desk asks you to wrap up, write the handoff note it names and stop.", "",
    "## Engine state", "", ...specs.map((s) => `- ${s.id}: ${s.state}`), "",
    prev ? `## The last on-demand lead's handoff note (${prev.id})\n\n${prev.note}` : "", "",
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}

const waitsFor = (db, id) => db.prepare("SELECT * FROM waits WHERE spec=? AND answered_at IS NULL ORDER BY asked_at").all(`lead:${id}`);

// An ask's new row, with the close of every question it still has open: nobody is left to hear the answer.
const ended = ({ db, now }, ask) => [["lead_asks", ask], ...waitsFor(db, ask.id).map((w) => ["waits", { ...w, answered_at: now(), answer: "closed", note: "the ask ended" }])];

function finishAsk(dctx, ask, reason) {
  const row = { ...ask, state: "done", ended_at: dctx.now(), ...(reason ? { reason } : {}) };
  dctx.emit("desk", { step: "lead_done", rows: ended(dctx, row), ask: ask.id });
}

function failAsk(dctx, ask, reason, screen) {
  const { now, emit } = dctx;
  const t = now();
  const spec = `lead:${ask.id}`;
  const wait = { id: `${spec}@${t}#f`, spec, step: "desk:lead_failed", question: `on-demand lead for "${ask.ask.slice(0, 200)}" failed: ${reason} (window ${ask.window || "claude"}${screen ? `; its screen: ${screen}` : ""})`,
    options: "retry|drop", asked_at: t, answered_at: null, answer: null, note: null, kind: "cannot_tell",
    recommendation: JSON.stringify({ option: "retry", why: "a retry starts a fresh lead", confidence: "low" }) };
  emit("desk", { step: "lead_failed", rows: [...ended(dctx, { ...ask, state: "failed", reason }), ["waits", wait]], ask: ask.id, reason });
}

function leadCard(dctx, ask, phase, more) {
  require("./index").post(dctx, `lead_${phase}`, (id) => cards.lead(id, phase, ask.ask.slice(0, 200), more), {}, { ask: ask.id });
}

// A skip ended the lead's spec: its open question is moot, and left open it would keep the lead from ever being wrapped up.
function closeSkippedQuestion(dctx, ask) {
  const { db, now, emit } = dctx;
  if (!ask.spec) return;
  const s = db.prepare("SELECT state, outcome FROM specs WHERE id=?").get(ask.spec);
  const w = inbox.openWaitFor(db, `lead:${ask.id}`);
  if (!w || !s || s.state !== "done" || s.outcome !== SKIPPED) return;
  dctx.atomic(() => emit("desk", { step: "lead_question_closed", rows: [["waits", { ...w, answered_at: now(), answer: "closed", note: "skipped by the user" }]], ask: ask.id }));
}

// When the ask's first note came in (its row holds only the text).
const notedAt = (db, ask) => db.prepare("SELECT MIN(ts) AS t FROM events WHERE kind='desk' AND json_extract(detail, '$.step')='lead_note' AND json_extract(detail, '$.ask')=?").get(ask.id).t || ask.note_asked_at;

function shut(dctx, ask) {
  try { dctx.lead.close({ pane: ask.pane, how: ask.how, since: ask.started_at }); } catch (_) { /* a window that cannot close is left; the ask goes on */ }
}

// The pane's visible text, kept for a look before it goes. -> the file, or null when it cannot be had.
function saveScreen(dctx, ask) {
  try {
    const text = dctx.lead.screen(ask.pane);
    if (text === null) return null;
    const file = path.join(briefDir(dctx.project), `${ask.id}.screen.txt`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
  } catch (_) { return null; } // the ask still fails
}

// A lead failed. A window or pane still there is dealt with now: its screen saved, what runs in it closed (nothing does
// when the lead exited to its shell), the claim dropped. retry and drop then never close anything.
function fail(dctx, ask, reason, exited = false) {
  let screen = null;
  if (ask.pane && dctx.lead.alive(ask.pane)) {
    screen = saveScreen(dctx, ask);
    if (!exited) shut(dctx, ask);
  }
  dctx.atomic(() => failAsk(dctx, { ...ask, pane: null, how: null }, reason, screen));
}

// A done ask's close takes a while: its claim ends once the pane is seen gone or, for a typed one, back at its shell.
function releasePanes(dctx) {
  const { db, emit, lead } = dctx;
  for (const a of db.prepare("SELECT * FROM lead_asks WHERE state='done' AND pane IS NOT NULL ORDER BY created_at").all()) {
    if (lead.alive(a.pane) && !(a.how === "typed" && lead.atShell(a.pane))) continue;
    dctx.atomic(() => emit("desk", { step: "lead_released", rows: [["lead_asks", { ...a, pane: null, how: null }]], ask: a.id }));
  }
}

// A queued ask whose spec ended before a lead came has nothing to do: it is closed. -> whether it was.
function moot(dctx, ask) {
  const s = ask.spec ? dctx.db.prepare("SELECT state FROM specs WHERE id=?").get(ask.spec) : null;
  if (!ask.spec || (s && s.state !== "done")) return false;
  dctx.atomic(() => finishAsk(dctx, ask, "spec ended"));
  return true;
}

// A session the desk did not start (a resident lead) holds window claude. A lead-run spec's turn is its lead's: the line
// the desk otherwise keeps back is published and the ask ends (the engine still waits for `engine done`). A typed ask
// stays queued, said once.
function behindResident(dctx) {
  const { db, emit } = dctx;
  for (const a of db.prepare("SELECT * FROM lead_asks WHERE state='queued' ORDER BY created_at").all()) {
    if (moot(dctx, a)) continue;
    if (a.spec) {
      dctx.atomic(() => {
        emit("desk", { step: "lead_handed", rows: ended(dctx, { ...a, state: "done", reason: HANDED, ended_at: dctx.now() }), ask: a.id, lead_line: `[Engine] your turn: ${a.spec}` });
        leadCard(dctx, a, "waiting", "window claude has a lead: it runs this spec");
      });
    } else if (a.reason !== TAKEN) {
      dctx.atomic(() => {
        emit("desk", { step: "lead_blocked", rows: [["lead_asks", { ...a, reason: TAKEN }]], ask: a.id });
        leadCard(dctx, a, "waiting", "window claude is taken by another session; it starts when that one ends");
      });
    }
  }
}

async function step(dctx) {
  const { db, now, emit, lead } = dctx;
  if (!lead) return;
  const t = now();
  releasePanes(dctx);
  let ask = db.prepare("SELECT * FROM lead_asks WHERE state IN ('starting','running','wrapping') ORDER BY created_at LIMIT 1").get();
  if (!ask) {
    const next = db.prepare("SELECT * FROM lead_asks WHERE state='queued' ORDER BY created_at LIMIT 1").get();
    if (!next || moot(dctx, next)) return;
    const occ = lead.occupied();
    if (occ.busy) { // the ask waits; behind a session the desk did not start, behindResident says so
      if (occ.pane && !db.prepare("SELECT 1 FROM lead_asks WHERE pane=? LIMIT 1").get(occ.pane)) behindResident(dctx);
      return;
    }
    const file = path.join(briefDir(dctx.project), `lead-${next.id}.md`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, brief(dctx, next));
    let h;
    try { h = lead.start({ id: next.id, brief: file }); } catch (e) {
      return fail(dctx, { ...next, brief: file }, `start failed: ${String((e && e.message) || e).split("\n")[0].slice(0, 200)}`);
    }
    dctx.atomic(() => {
      emit("desk", { step: "lead_started", rows: [["lead_asks", { ...next, state: "starting", reason: null, window: h.window, pane: h.pane, how: h.how, brief: file, started_at: t }]], ask: next.id, window: h.window });
      leadCard(dctx, next, "started");
    });
    return;
  }
  closeSkippedQuestion(dctx, ask);
  const alive = lead.alive(ask.pane);
  const seen = alive ? lead.status(ask.pane) : null;
  // a record last written before this start is an earlier session's, left on a pane that was typed into again
  const rec = seen && seen.updatedAt < Math.floor(ask.started_at) ? null : seen;
  if (ask.state === "starting") {
    if (!alive) return fail(dctx, ask, "the window is gone");
    if (rec) return dctx.atomic(() => emit("desk", { step: "lead_running", rows: [["lead_asks", { ...ask, state: "running" }]], ask: ask.id }));
    if (t - ask.started_at > START_S) return fail(dctx, ask, "no session within 2 min (a trust dialog or an expired login?)");
    return;
  }
  // a typed lead's pane outlives it: once it was seen running, a shell in front again means it is gone
  const exited = alive && ask.how === "typed" && lead.atShell(ask.pane);
  if (!alive || exited) {
    if (ask.state !== "wrapping") return fail(dctx, ask, exited ? "the lead exited" : "the window is gone", exited);
    return dctx.atomic(() => {
      finishAsk(dctx, { ...ask, pane: null }); // nothing of the desk's runs there any more
      if (ask.note) leadCard(dctx, ask, "done"); // it left by itself after its note
    });
  }
  if (ask.state === "running") {
    const open = waitsFor(db, ask.id).length > 0;
    const answered = db.prepare("SELECT MAX(answered_at) AS t FROM waits WHERE spec=?").get(`lead:${ask.id}`).t || 0;
    const s = ask.spec ? db.prepare("SELECT state FROM specs WHERE id=?").get(ask.spec) : null;
    // a lead that asked has been ready since the question: it idles from the answer on
    const idle = rec && rec.state === "ready" && t - Math.max(Number(rec.since), answered) >= IDLE_S();
    if (!idle || open || (ask.spec && s && s.state !== "done")) return;
    const file = path.join(briefDir(dctx.project), `note-${ask.id}.md`);
    return dctx.atomic(() => emit("desk", { step: "lead_wrap", rows: [["lead_asks", { ...ask, state: "wrapping", note_asked_at: t }]], ask: ask.id, lead_line: WRAP(file) }));
  }
  if (ask.state === "wrapping") {
    // a typed lead is closed once its turn after the note is over, so that /exit ends it cleanly; a created window at once
    const due = ask.note
      ? ask.how !== "typed" || (rec && rec.state === "ready") || t - notedAt(db, ask) >= EXIT_S
      : t - ask.note_asked_at >= NOTE_S();
    if (!due) return;
    shut(dctx, ask);
    dctx.atomic(() => {
      finishAsk(dctx, ask);
      leadCard(dctx, ask, "done", ask.note ? null : "no note");
    });
  }
}

function wire(dctx) {
  if (dctx.lead === undefined || dctx.lead === null) dctx.lead = require("./lead_tmux").create(dctx);
  dctx.leadStep = step;
}

module.exports = { step, brief, wire, START_S, IDLE_S, NOTE_S, EXIT_S, WRAP };
