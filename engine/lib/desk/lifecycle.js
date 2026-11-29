"use strict";
// The on-demand lead's window (desk spec §4): start one lead per project in the session's window `claude`, watch it,
// ask it for a handoff note when its ask is done and it has idled IDLE_S at its prompt, then close the window. A lead
// that does not come up within START_S, or whose window goes, parks its ask as awaiting you (retry|drop).
// The window itself is the seam dctx.lead (lead_tmux.js; a fake in tests): occupied(), start({id, brief}) -> {window,
// pane, how}, status(pane) -> {state, since} | null, alive(pane), close({pane, how}).
const fs = require("node:fs");
const path = require("node:path");
const paths = require("../engine/paths");
const cards = require("./cards");
const inbox = require("../engine/inbox");
const { SKIPPED } = require("./actions");

const START_S = 120;
const IDLE_S = () => Number(process.env.TC_DESK_IDLE_S) || 600;
const NOTE_S = () => Number(process.env.TC_DESK_NOTE_S) || 600;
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

function failAsk(dctx, ask, reason) {
  const { now, emit } = dctx;
  const t = now();
  const spec = `lead:${ask.id}`;
  const wait = { id: `${spec}@${t}#f`, spec, step: "desk:lead_failed", question: `on-demand lead for "${ask.ask.slice(0, 200)}" failed: ${reason} (window ${ask.window || "claude"})`,
    options: "retry|drop", asked_at: t, answered_at: null, answer: null, note: null, kind: "cannot_tell",
    recommendation: JSON.stringify({ option: "retry", why: "a retry starts a fresh lead", confidence: "low" }) };
  emit("desk", { step: "lead_failed", rows: [["lead_asks", { ...ask, state: "failed", reason }], ["waits", wait]], ask: ask.id, reason });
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

async function step(dctx) {
  const { db, now, emit, lead } = dctx;
  if (!lead) return;
  const t = now();
  let ask = db.prepare("SELECT * FROM lead_asks WHERE state IN ('starting','running','wrapping') ORDER BY created_at LIMIT 1").get();
  if (!ask) {
    const next = db.prepare("SELECT * FROM lead_asks WHERE state='queued' ORDER BY created_at LIMIT 1").get();
    if (!next) return;
    const s = next.spec ? db.prepare("SELECT state FROM specs WHERE id=?").get(next.spec) : null;
    if (next.spec && (!s || s.state === "done")) { // its spec ended before a lead came: nothing to do
      dctx.atomic(() => emit("desk", { step: "lead_done", rows: [["lead_asks", { ...next, state: "done", reason: "spec ended", ended_at: t }]], ask: next.id }));
      return;
    }
    const occ = lead.occupied();
    if (occ.busy) return; // a lead (resident or not) is in window claude: the ask waits
    const file = path.join(briefDir(dctx.project), `lead-${next.id}.md`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, brief(dctx, next));
    let h;
    try { h = lead.start({ id: next.id, brief: file }); } catch (e) {
      dctx.atomic(() => failAsk(dctx, { ...next, brief: file }, `start failed: ${String((e && e.message) || e).split("\n")[0].slice(0, 200)}`));
      return;
    }
    dctx.atomic(() => {
      emit("desk", { step: "lead_started", rows: [["lead_asks", { ...next, state: "starting", window: h.window, pane: h.pane, how: h.how, brief: file, started_at: t }]], ask: next.id, window: h.window });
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
    if (!alive) return dctx.atomic(() => failAsk(dctx, ask, "the window is gone"));
    if (rec) return dctx.atomic(() => emit("desk", { step: "lead_running", rows: [["lead_asks", { ...ask, state: "running" }]], ask: ask.id }));
    if (t - ask.started_at > START_S) return dctx.atomic(() => failAsk(dctx, ask, "no session within 2 min (a trust dialog or an expired login?)"));
    return;
  }
  if (!alive) {
    if (ask.state === "wrapping") return dctx.atomic(() => emit("desk", { step: "lead_done", rows: [["lead_asks", { ...ask, state: "done", ended_at: t }]], ask: ask.id }));
    return dctx.atomic(() => failAsk(dctx, ask, "the window is gone"));
  }
  if (ask.state === "running") {
    const open = db.prepare("SELECT 1 FROM waits WHERE spec=? AND answered_at IS NULL").get(`lead:${ask.id}`);
    const s = ask.spec ? db.prepare("SELECT state FROM specs WHERE id=?").get(ask.spec) : null;
    const idle = rec && rec.state === "ready" && t - Number(rec.since) >= IDLE_S();
    if (!idle || open || (ask.spec && s && s.state !== "done")) return;
    const file = path.join(briefDir(dctx.project), `note-${ask.id}.md`);
    return dctx.atomic(() => emit("desk", { step: "lead_wrap", rows: [["lead_asks", { ...ask, state: "wrapping", note_asked_at: t }]], ask: ask.id, lead_line: WRAP(file) }));
  }
  if (ask.state === "wrapping" && (ask.note || t - ask.note_asked_at >= NOTE_S())) {
    try { lead.close({ pane: ask.pane, how: ask.how, window: ask.window }); } catch (_) { /* a window that cannot close is left; the ask still ends */ }
    dctx.atomic(() => {
      emit("desk", { step: "lead_done", rows: [["lead_asks", { ...ask, state: "done", ended_at: t }]], ask: ask.id });
      leadCard(dctx, ask, "done", ask.note ? null : "no note");
    });
  }
}

function wire(dctx) {
  if (dctx.lead === undefined || dctx.lead === null) dctx.lead = require("./lead_tmux").create(dctx);
  dctx.leadStep = step;
}

module.exports = { step, brief, wire, START_S, IDLE_S, NOTE_S, WRAP };
