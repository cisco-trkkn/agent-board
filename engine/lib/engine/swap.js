"use strict";
// The context swap (spec S1 goal 1 and settled point 6): a lead or worker whose context is over a threshold is asked
// for its handoff doc, closed once the doc is on disk, and replaced in the same window and worktree by a fresh agent
// that starts from that doc. A teammate is its lead's to replace: the lead gets one line.
//
//   tick(ctx, now)                  once per engine tick: goes on with every swap under way, then starts new ones
//   request(ctx, pane, now, {doc})  `engine pane swap <pane> [--doc <doc>]`: records the swap; the ticks run it
//   holds(db, pane)                 rules 1-3 and 6 skip the pane (its doc is there; it is being closed or replaced)
//
// A swap's state is one watch_timers row (rule 0, the pane, cond `swap`): `stage` is its step, `since` when the swap
// line was typed (or the swap was asked for), `data` the rest. An engine restart goes on from that row.
//   want   asked for on demand; the swap line is typed at the pane's next prompt
//   doc    the line is typed; the doc is awaited, with no deadline (rule 1 or 8 catches one that never comes). It is
//          looked for once the pane's turn has ended: a doc another agent of the project wrote meanwhile is not its own
//   ready  the doc is on disk; the pane is closed and replaced when it is at its prompt
//   start  the close is verified; the fresh agent is owed
//   tell   the fresh agent runs; the refreshed line is owed (typed on the next tick, from a new snapshot)
//   failed the close or the start failed; kept so the same agent is not asked again, dropped when it is gone or small
// Never typed into, closed or replaced: a pane with a permission or question dialog open. While the project is over its
// usage limit (the snapshot's limit_hold) no step is taken and no swap starts.
// A close is awaited (up to 2 × r5_close_s + 2 × r4_kill_grace_s), and the tick's snapshot is that old once it is over:
// the tick ends there. What is typed, closed or asked next is the next tick's, from its own snapshot.
// Thinkers: not covered (a thinker is never swapped); its helpers are teammates, and their swap line goes to it.
// ctx: panes.js's seams, and { handoffs, briefDir, rootOf(dir), post(text), ask(action, now), warn(msg) }.
const fs = require("node:fs");
const path = require("node:path");
const paths = require("./paths");
const pt = require("./panetable");
const snapshot = require("./snapshot");
const panes = require("./panes");
const { mainRoot } = require("../registry/git");

const edb = new Proxy({}, { get: (_, k) => require("./db")[k] });

const RULE = 0;
const COND = "swap";
const COND_MATE = "swap-teammate";   // a teammate's crossing already told to its lead: stage 1 soft, 2 hard
const COND_FROM = "swap-from";       // on a fresh pane: the session it replaced, until the snapshot shows its own
const COND_DIALOG = "swap-dialog";   // rule 1's ask for a dialog open past the hard threshold
const STEPS = { want: 0, doc: 1, ready: 2, start: 3, tell: 4, failed: 9 };
const STEP_OF = Object.fromEntries(Object.entries(STEPS).map(([k, v]) => [v, k]));
const DIALOG = new Set(["permission", "question"]);
const AWAITS = new Set(["want", "doc", "ready"]);   // the steps in which the pane is still the agent to be swapped
const ASK_OPTIONS = ["nudge", "close", "leave"];

const SWAP_LINE = "[Engine] context swap: run agent-board:handoff (engine swap, no confirm)";
const promptFor = (doc) => `Read ${doc} and continue from where the previous session left off.`;
const refreshedLine = (window, doc) => `[Engine] refreshed ${window}: fresh agent from ${doc}`;
const kilo = (n) => Math.floor((Number.isFinite(n) ? n : 0) / 1000);
const err = (code, msg) => Object.assign(new Error(msg), { code });

// ---- the state row ---------------------------------------------------------------------------------------------

// -> null, or { pane, step, since, kind, doc, root, sid, o, new_pane }
function state(db, pane) {
  const t = pt.timer(db, RULE, pane, COND);
  if (!t) return null;
  let d = {};
  try { d = JSON.parse(t.data) || {}; } catch (_) { d = {}; }
  return { ...d, pane, step: STEP_OF[t.stage] || "failed", since: t.since };
}
function save(db, s, step) {
  const { pane, step: _old, since, ...data } = s;
  pt.setTimer(db, RULE, pane, COND, { since, stage: STEPS[step], data: JSON.stringify(data) });
  s.step = step;
}
const drop = (db, pane) => pt.dropTimer(db, RULE, pane, COND);
const note = (ctx, s, outcome, ts, extra = {}) => edb.event(ctx.db, { kind: "pane_swap", ts, pane: s.pane, detailKind: s.kind, doc: s.doc || null, outcome, ...extra });

// True from the doc being on disk to the refreshed line: the pane is being closed or replaced, and no other rule acts on
// it. While the doc is awaited it is false on purpose: an agent that never writes one is idle with work pending.
function holds(db, pane) {
  const s = state(db, pane);
  return !!s && (s.step === "ready" || s.step === "start" || s.step === "tell");
}

// ---- the handoff doc (plan assumption A5) ----------------------------------------------------------------------

const handoffsDir = (ctx) => ctx.handoffs || path.join(process.env.TC_STATE || path.join(process.env.HOME || require("node:os").homedir(), ".local/state/agent-board"), "handoffs");
// The project a pane works for: its repo's main checkout (a worktree belongs to one), the directory itself outside git.
const projectRoot = (ctx, dir) => (dir ? (ctx.rootOf || mainRoot)(dir) : null);
const real = (p) => { try { return fs.realpathSync(p); } catch (_) { return p; } };

function firstLine(file) {
  const fd = fs.openSync(file, "r");
  try {
    const b = Buffer.alloc(4096);
    return b.toString("utf8", 0, fs.readSync(fd, b, 0, b.length, 0)).split("\n")[0].replace(/\r$/, "");
  } finally { fs.closeSync(fd); }
}

// The newest .md directly in `dir` whose first line is `Project: <root>`, written at or after `since`, and not one of
// `taken` (paths); else null.
function findDoc(dir, root, since, taken = []) {
  if (!root) return null;
  let names;
  try { names = fs.readdirSync(dir).sort(); } catch (_) { return null; }
  let best = null;
  for (const n of names) {
    if (!n.endsWith(".md")) continue;
    const file = path.join(dir, n);
    if (taken.includes(file)) continue;
    let at; let first;
    try {
      const st = fs.statSync(file);
      if (!st.isFile()) continue;
      at = st.mtimeMs / 1000;
      first = firstLine(file);
    } catch (_) { continue; }
    if (at < since || !first.startsWith("Project: ")) continue;
    const named = first.slice("Project: ".length);
    if (named !== root && real(named) !== real(root)) continue;
    if (!best || at > best.at) best = { at, file };
  }
  return best ? best.file : null;
}
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch (_) { return false; } };
// The docs other panes' swaps took: one doc starts one fresh agent.
const takenBy = (db, pane) => db.prepare("SELECT DISTINCT json_extract(detail, '$.doc') AS doc FROM events WHERE kind='pane_swap' " +
  "AND json_extract(detail, '$.doc') IS NOT NULL AND json_extract(detail, '$.pane')!=?").all(pane).map((r) => r.doc);

// ---- when a swap starts ----------------------------------------------------------------------------------------

// By name, and by owner: two teams of one session can each have a helper of the same name.
const busyMate = (p, snap) => (p.teammates || []).some((name) => snap.panes.some((m) => m.role === "teammate" && m.session === p.session && m.name === name
  && (!m.owner || m.owner === p.pane) && m.state === "spinner"));

// What the thresholds say about one snapshot pane, with nothing under way for it:
//   null                     nothing
//   { act: "swap", kind }    type the swap line now (kind soft|hard)
//   { act: "dialog" }        past the hard threshold with a dialog open: never typed into; rule 1's ask after swap_dialog_s
//   { act: "lead", kind }    a teammate: its lead is told
function decide(p, snap, caps) {
  const n = p.context_tokens;
  if (!Number.isFinite(n) || p.state === "gone") return null;
  if (!(n > caps.swap_soft_tokens)) return null;
  const hard = n > caps.swap_hard_tokens;
  const kind = hard ? "hard" : "soft";
  if (p.role === "teammate") return { act: "lead", kind };
  if (p.role !== "lead" && p.role !== "worker") return null;   // a job's pane is its engine job's
  if (DIALOG.has(p.state)) return hard ? { act: "dialog" } : null;
  if (p.state !== "prompt") return null;
  if (busyMate(p, snap)) return null;
  if (!hard && p.asked) return null;   // a soft swap never interrupts a question to the user
  return { act: "swap", kind };
}

// A new swap's row for the pane `d` (panes.describe) is.
function fresh(ctx, d, pane, kind, now) {
  const { role, window, session, dir, name } = d.o;
  return { pane, since: now, kind, doc: null, sid: d.o.resume || null, o: { role, window, session, dir, name },
    root: projectRoot(ctx, dir || (d.row && d.row.cwd) || null) };
}

function typeSwapLine(ctx, s, now) {
  panes.typeLine(ctx, s.pane, SWAP_LINE);
  s.since = now;   // the doc must be written after this
  save(ctx.db, s, "doc");
  note(ctx, s, "asked", now);
}

function tellLead(ctx, snap, p, tab, kind, now) {
  const r = panes.askLead(ctx, snap, p, tab, `context ${kilo(p.context_tokens)}K`);
  if (r.asked) edb.event(ctx.db, { kind: "pane_swap", ts: now, pane: p.pane, detailKind: kind, doc: null, outcome: "asked_lead", lead: r.lead });
  return r;
}

// Rule 1's ask, once per dialog: the dialog began at p.since, so a wait made at or after that is this dialog's.
function askDialog(ctx, p, now) {
  if (ctx.db.prepare("SELECT 1 FROM watch_waits WHERE rule=1 AND subject=? AND cond=? AND created_at>=?").get(p.pane, COND_DIALOG, p.since)) return;
  const question = `${p.name || p.window} (${p.pane}) is at ${kilo(p.context_tokens)}K context with a ${p.state} dialog open ${Math.floor((now - p.since) / 60)} min: ` +
    "it is not swapped while the dialog is open";
  if (ctx.ask) { ctx.ask({ rule: 1, subject: p.pane, cond: COND_DIALOG, kind: "ask", target: p.pane, text: question, options: ASK_OPTIONS }, now); return; }
  const w = pt.openWait(ctx.db, { rule: 1, subject: p.pane, cond: COND_DIALOG, question, options: ASK_OPTIONS.join("|") }, now);
  if (w.created) edb.event(ctx.db, { kind: "watch_ask", ts: now, rule: 1, pane: p.pane, cond: COND_DIALOG, wait: w.id, question, options: ASK_OPTIONS });
}

// ---- the steps -------------------------------------------------------------------------------------------------

function writeBrief(ctx, s) {
  const dir = ctx.briefDir || path.join(paths.engineDir(), "swap");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${ctx.project}-${s.pane.replace(/[^0-9A-Za-z]/g, "")}-${Math.floor(s.since)}.md`);
  fs.writeFileSync(file, promptFor(s.doc) + "\n");
  return file;
}

// The project's thread: one progress line in the feed, which the board's relay posts.
function post(ctx, text, now) {
  if (ctx.post) return ctx.post(text);
  try {
    const p = paths.feedPath(ctx.project);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.appendFileSync(p, JSON.stringify({ ts: now, src: "engine", project: ctx.project, spec: "", kind: "pane_swap", tier: "progress", text, refs: {} }) + "\n");
  } catch (_) { /* best effort, as every feed line */ }
  return undefined;
}

function fail(ctx, s, outcome, ts, extra) {
  save(ctx.db, s, "failed");
  note(ctx, s, outcome, ts, extra);
}

// The fresh agent runs: remember which session it replaced, so a snapshot row that still shows the old session's size
// for a pane respawned in place (a lead keeps its pane id) is not taken for the new agent's.
function started(ctx, s, st, ts) {
  s.new_pane = st.pane;
  save(ctx.db, s, "tell");
  if (s.sid) pt.setTimer(ctx.db, RULE, st.pane, COND_FROM, { since: ts, stage: 0, data: s.sid });
  note(ctx, s, "started", ts, { new_pane: st.pane });
}

// Goes on with one swap as far as this tick's snapshot allows. `tk.stale` is set when a close begins: the snapshot is
// older than that close from then on, whatever comes of it.
async function advance(ctx, snap, pane, now, tk) {
  const clock = panes.seam(ctx, "clock");
  const s = state(ctx.db, pane);
  const p = snap.panes.find((x) => x.pane === pane) || null;
  const gone = (p && p.state === "gone") || (snap.gone || []).includes(pane);
  // The dialog its ask was about is over (answered, or the pane left with it): the ask goes here, because the tick
  // may end at this pane's close, and the pane may be in no later snapshot.
  if (gone || (p && !DIALOG.has(p.state))) pt.clearWaits(ctx.db, 1, pane, COND_DIALOG, now);

  if (s.step === "failed") {
    if (gone || (p && !(p.context_tokens > ctx.caps.swap_soft_tokens))) drop(ctx.db, pane);
    return;
  }
  if (snap.limit_hold) return;   // as rules 1-3: nothing is typed, closed or started while the project is over its usage limit
  if (s.step === "want") {
    if (gone) { drop(ctx.db, pane); note(ctx, s, "gone", now); return; }
    if (!p || p.state !== "prompt") return;   // busy, or a dialog: never typed into
    typeSwapLine(ctx, s, now);
    return;   // its answer is a later tick's
  }
  if (s.step === "doc") {
    if (!gone && (!p || p.state !== "prompt")) return;   // its turn has not ended: the doc is its last act
    const doc = findDoc(handoffsDir(ctx), s.root, s.since, takenBy(ctx.db, pane));
    if (!doc) {
      if (gone) { drop(ctx.db, pane); note(ctx, s, "gone", now); }   // it left with no doc: nothing to start from
      return;
    }
    s.doc = doc;
    save(ctx.db, s, "ready");
    note(ctx, s, "doc", now);
  }
  if (s.step === "ready") {
    if (!isFile(s.doc)) {   // never closed before the doc is on disk
      const lost = s.doc;
      s.doc = null;
      save(ctx.db, s, "doc");
      note(ctx, s, "doc_missing", now, { lost });
      return;
    }
    if (!gone && (!p || p.state !== "prompt")) return;   // its turn has not ended, or a dialog is open
    if (p && p.session_id) s.sid = p.session_id;
    // Whatever goes wrong here ends the swap with one event, and is not tried again on its own: before the close
    // nothing was closed (a refused dry run, a refused hold); after it, a second try could start a second agent.
    let r;
    try {
      r = await panes.replace(ctx, pane, now, { ...s.o, brief: writeBrief(ctx, s) }, { pid: p && !gone ? p.pid : 0,
        beforeClose: () => { tk.stale = true; },
        onClosed: (c) => { save(ctx.db, s, "start"); note(ctx, s, "closed", clock.now(), { close: c.outcome }); } });
    } catch (e) {
      fail(ctx, s, s.step === "start" ? "start_failed" : "failed", clock.now(), { error: e.message });
      return;
    }
    if (!r.verified) { fail(ctx, s, "close_failed", clock.now(), { close: r.outcome }); return; }
    started(ctx, s, r.started, r.at);
    return;   // the refreshed line is the next tick's
  }
  if (s.step === "start") {   // only after an engine restart: the close was verified by the engine before
    let st;
    try { st = panes.start(ctx, { ...s.o, brief: writeBrief(ctx, s) }, now); } catch (e) {
      fail(ctx, s, "start_failed", now, { error: e.message });
      return;
    } finally {
      if (s.o.role === "lead") panes.letGo(ctx, pane);   // the engine that held it is gone
    }
    started(ctx, s, st, now);
    return;
  }
  if (s.step === "tell") {
    const text = refreshedLine(s.o.window, s.doc);
    let told = "thread";
    const lead = s.o.role === "lead" ? null : snap.panes.find((x) => x.role === "lead" && x.session === s.o.session && x.state !== "gone");
    if (lead && DIALOG.has(lead.state)) return;   // never into a dialog: the line waits
    if (lead) { panes.typeLine(ctx, lead.pane, text); told = lead.pane; } else post(ctx, text, clock.now());
    drop(ctx.db, pane);
    note(ctx, s, "refreshed", clock.now(), { told });
  }
}

const rowsOf = (db, cond) => db.prepare("SELECT subject, stage, data FROM watch_timers WHERE rule=? AND cond=? ORDER BY since, subject").all(RULE, cond);

// One engine tick. No snapshot, no step. One pane's error is one stderr line: the other panes still get their tick.
async function tick(ctx, now) {
  const snap = snapshot.read(ctx, now);
  if (!snap) return;
  const db = ctx.db;
  const warn = (pane, e) => (ctx.warn || ((m) => process.stderr.write(`swap: ${m}\n`)))(`${pane}: ${String(e && e.message ? e.message : e).split("\n")[0]}`);
  const byId = new Map(snap.panes.map((p) => [p.pane, p]));
  const goneIds = new Set(snap.gone || []);
  const under = rowsOf(db, COND).map((r) => r.subject);
  const tk = { stale: false };
  for (const pane of under) {
    try { await advance(ctx, snap, pane, now, tk); } catch (e) { warn(pane, e); }
    if (tk.stale) return;   // a close was awaited: every pane of this snapshot may have a dialog open by now
  }

  // a fresh pane's mark goes when the snapshot shows its own session, or the pane is gone
  const from = new Map();
  for (const r of rowsOf(db, COND_FROM)) {
    const p = byId.get(r.subject);
    const tab = pt.getPane(db, r.subject);
    if ((p && (p.state === "gone" || (p.session_id && p.session_id !== r.data))) || (!p && (goneIds.has(r.subject) || (tab && tab.closed_at)))) pt.dropTimer(db, RULE, r.subject, COND_FROM);
    else from.set(r.subject, r.data);
  }
  if (snap.limit_hold) return;   // nothing new is typed or asked either

  const handled = new Set(under);
  for (const p of snap.panes) {
    if (from.has(p.pane)) continue;
    // A pane with a swap under way gets no second one, and its dialog is still looked at while it is the old agent.
    const mine = handled.has(p.pane);
    if (mine) { const s = state(db, p.pane); if (!s || !AWAITS.has(s.step)) continue; }
    const d = decide(p, snap, ctx.caps);
    if (p.role === "teammate") {
      const m = pt.timer(db, RULE, p.pane, COND_MATE);
      if (!d) {   // under the threshold again (replaced, or compacted): the next crossing is a new one
        if (m && (p.state === "gone" || (Number.isFinite(p.context_tokens) && !(p.context_tokens > ctx.caps.swap_soft_tokens)))) pt.dropTimer(db, RULE, p.pane, COND_MATE);
        continue;
      }
      const level = d.kind === "hard" ? 2 : 1;
      if (m && m.stage >= level) continue;
      let r;
      try { r = tellLead(ctx, snap, p, pt.getPane(db, p.pane) || null, d.kind, now); } catch (_) { continue; }   // no lead to tell
      if (r.asked) pt.setTimer(db, RULE, p.pane, COND_MATE, { since: now, stage: level, data: null });
      continue;
    }
    if (d && d.act === "dialog") {
      if (Number.isFinite(p.since) && now - p.since >= ctx.caps.swap_dialog_s) askDialog(ctx, p, now);
      continue;
    }
    if (p.role === "lead" || p.role === "worker") pt.clearWaits(db, 1, p.pane, COND_DIALOG, now);   // the condition cleared
    if (!d || mine) continue;
    try { typeSwapLine(ctx, fresh(ctx, panes.describe(ctx, p.pane, now), p.pane, d.kind, now), now); } catch (e) { warn(p.pane, e); }
  }
}

// On demand: the caller decided, so the pane's size, a question it asked and a teammate mid-turn do not hold it; a
// dialog still does. With a doc (the relay alias): no swap line and no wait, the pane is swapped once its turn has
// ended. Without: the swap line now when the pane is at its prompt, else at its next prompt.
// -> { pane, step, typed[, doc][, already] }; for a teammate, askLead's { asked, lead[, held] }.
// Throws no_doc, unknown_pane, job_pane, gone_pane.
function request(ctx, pane, now, opts = {}) {
  const doc = opts.doc || null;
  if (doc && !isFile(doc)) throw err("no_doc", `no handoff doc ${doc}`);
  const d = panes.describe(ctx, pane, now);
  if (d.role === "job") throw err("job_pane", `${pane} is a job's pane: its engine job owns it, so it is not swapped here`);
  if (!d.row || d.row.state === "gone") throw err("gone_pane", `${pane} is gone: there is no agent to swap`);
  if (d.role === "teammate") return tellLead(ctx, d.snap, d.row, d.tab, "manual", now);
  const have = state(ctx.db, pane);
  if (have && have.step !== "failed") {
    if (!doc || (have.step !== "want" && have.step !== "doc")) return { pane, step: have.step, typed: false, already: true };
    have.doc = doc;   // the doc it was asked for, handed over by the caller
    save(ctx.db, have, "ready");
    note(ctx, have, "doc", now);
    return { pane, step: "ready", typed: false, doc };
  }
  const s = fresh(ctx, d, pane, "manual", now);
  if (doc) {
    s.doc = doc;
    save(ctx.db, s, "ready");
    note(ctx, s, "doc", now);
    return { pane, step: "ready", typed: false, doc };
  }
  if (d.row.state === "prompt") { typeSwapLine(ctx, s, now); return { pane, step: "doc", typed: true }; }
  save(ctx.db, s, "want");
  return { pane, step: "want", typed: false };
}

module.exports = { tick, request, state, holds, decide, findDoc, projectRoot, SWAP_LINE, promptFor, refreshedLine };
