"use strict";
// The queue runner (spec section 6): the inbox writers (`enqueue`, `done`, `drop`), the predicate that says whether a queue
// is unfinished, and the loop `engine start` runs. The core owns the turn (core.js startQueued) and every event; this
// file never writes a table but `inbox`.
const inbox = require("./inbox");
const lead = require("./lead");
const queueReport = require("./queue_report");

// The report hook of the real engine (core.start({report})): the morning report.
// No reportPath on purpose: the core then answers "not done" for a queue_report step left at intent, and the hook (idempotent:
// every outside call is a keyed step, the marker keeps the file name) runs again, so a kill after the file was written still
// gets its commit, its artifact and its awake off.
const reportHooks = { report: queueReport.write };

// A spec that still needs the engine: not done, and not a parked spec a forced end (`engine stop`) already failed (it
// keeps its wait and resumes on a signal: spec section 11). A parked spec no end has failed is open: the engine idles
// for it, and a start after a kill has it to wait on.
// One that has an answer waiting (stored on its wait with no new open wait, or a signal still in the inbox) or a drop
// still in the inbox is open: the restore path must apply it.
const OPEN = "state!='done' AND NOT (state='awaiting_you' AND outcome IS NOT NULL" +
  " AND NOT EXISTS (SELECT 1 FROM inbox i WHERE i.spec=specs.id AND i.kind IN ('signal', 'drop') AND i.state='new')" +
  " AND (EXISTS (SELECT 1 FROM waits w WHERE w.spec=specs.id AND w.answered_at IS NULL)" +
  " OR NOT EXISTS (SELECT 1 FROM waits w WHERE w.spec=specs.id AND w.answered_at IS NOT NULL)))";
const openSpecs = (db) => db.prepare(`SELECT id FROM specs WHERE ${OPEN} ORDER BY position, created_at`).all().map((r) => r.id);

// The spec ids of an unfinished queue, in queue order; [] when there is none. One predicate for `status --unfinished`,
// `start --preflight` and the restore path (R12): the open specs, or, when every spec has ended, the specs enqueued
// (spec_added with `queued`) after the last queue_finished: an engine killed between its last spec's end and the
// queue's end still has the end to write. Specs added by `engine run` carry no `queued` and open no queue.
function unfinished(db) {
  const ids = openSpecs(db);
  if (ids.length) return ids;
  const fin = db.prepare("SELECT MAX(seq) AS s FROM events WHERE kind='queue_finished'").get().s || 0;
  return db.prepare("SELECT id FROM specs WHERE id IN (SELECT spec FROM events WHERE kind='spec_added' AND seq>? AND json_extract(detail, '$.queued')=1) " +
    "ORDER BY position, created_at").all(fin).map((r) => r.id);
}

const pendingEnqueue = (db) => db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE state='new' AND source='user' AND kind='enqueue'").get().n;

// `engine enqueue`: one inbox row; the same spec and batch twice is one row. The core turns it into the spec when drained.
function enqueue(db, spec, payload, now) {
  inbox.insert(db, { source: "user", source_id: `enqueue:${spec}@${payload.batch}`, spec, kind: "enqueue", payload }, now);
}

// `engine done`: returns the exit code and message instead of exiting, as inbox.signal does. Writes only the inbox.
// `branch` (from --branch, optional) is the lead-run spec's own branch: the core's done handler records it on the spec.
function done(db, spec, outcome, now, branch) {
  const s = db.prepare("SELECT runner, state FROM specs WHERE id=?").get(spec);
  if (!s || s.runner !== "lead" || s.state !== "running") return { rc: 2, msg: `no lead turn open for ${spec}` };
  inbox.insert(db, { source: "user", source_id: `done:${spec}`, spec, kind: "done", payload: { outcome: String(outcome), ...(branch ? { branch: String(branch) } : {}) } }, now);
  return { rc: 0 };
}

// Why `engine drop` may not end the spec, or null when it may: a queued or parked spec, or a lead-run spec in `running`,
// with no job of the engine's running for it. The command and the core's drain ask the same question.
function dropRefusal(db, spec) {
  const s = db.prepare("SELECT runner, state FROM specs WHERE id=?").get(spec);
  if (!s) return `${spec} is not in the queue`;
  if (s.state === "done") return `${spec} is done`;
  const lead = s.runner === "lead";
  const allowed = s.state === "queued" || s.state === "planning" || s.state === "awaiting_you" || (lead && s.state === "running"); // planning runs no job
  const job = !lead && db.prepare("SELECT 1 FROM jobs WHERE spec=? AND state='running' LIMIT 1").get(spec);
  return allowed && !job ? null : `${spec} is ${s.state}: stop its job first`;
}

// A plan `engine plan-ready` sent that the engine has not drained yet: no second one is taken, and no deadline sets the spec aside.
const planPending = (db, spec) => !!db.prepare("SELECT 1 FROM inbox WHERE spec=? AND source='user' AND kind='plan_ready' AND state='new' LIMIT 1").get(spec);

// Why `engine plan-ready` may not hand over a plan for the spec, or null when it may: only a spec that is `planning`
// and has no plan yet waits for one. A spec set aside (its question open) takes none until the question is answered.
function planRefusal(db, spec) {
  const s = db.prepare("SELECT state, plan FROM specs WHERE id=?").get(spec);
  if (!s) return `${spec} is not in the queue`;
  if (s.state === "awaiting_you") return `${spec} is awaiting_you: answer its question first`;
  if (s.state !== "planning") return `${spec} is ${s.state}: no plan is wanted for it`;
  if (s.plan || planPending(db, spec)) return `${spec} already has its plan`;
  return null;
}

// A drop the engine has not drained yet: until it has, no answer of the spec is applied and the spec does not start.
const dropPending = (db, spec) => !!db.prepare("SELECT 1 FROM inbox WHERE spec=? AND source='user' AND kind='drop' AND state='new' LIMIT 1").get(spec);

// `engine drop`: as `done`, returns the exit code and message and writes only the inbox. A drop the core refused leaves its
// row behind, so a later drop of the spec takes the next source id: with the same one its row would be ignored.
function drop(db, spec, outcome, now) {
  const why = dropRefusal(db, spec) || (dropPending(db, spec) ? `${spec} already has a drop waiting for the engine` : null);
  if (why) return { rc: 1, msg: why };
  const n = db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE spec=? AND source='user' AND kind='drop'").get(spec).n;
  inbox.insert(db, { source: "user", source_id: n ? `drop:${spec}#${n + 1}` : `drop:${spec}`, spec, kind: "drop", payload: { outcome: String(outcome) } }, now);
  return { rc: 0 };
}

// Why `engine set-integration` may not change the spec, or null when it may: only a queued spec has not used its
// integration yet. The command and the core's drain ask the same question.
function setIntegrationRefusal(db, spec) {
  const s = db.prepare("SELECT state FROM specs WHERE id=?").get(spec);
  if (!s) return `${spec} is not in the queue`;
  return s.state === "queued" ? null : `${spec} is ${s.state}: only a queued spec can change`;
}

// `engine set-integration`: as `drop`, returns the exit code and message and writes only the inbox. An unknown spec is a
// usage error (2), a started one a refusal (1). Each row takes the next source id, so a refused or applied one does not
// swallow the next.
function setIntegration(db, spec, integration, push, now) {
  if (!db.prepare("SELECT 1 FROM specs WHERE id=?").get(spec)) return { rc: 2, msg: `${spec} is not in the queue` };
  const why = setIntegrationRefusal(db, spec);
  if (why) return { rc: 1, msg: why };
  const n = db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE spec=? AND source='user' AND kind='set_integration'").get(spec).n;
  inbox.insert(db, { source: "user", source_id: n ? `set_integration:${spec}#${n + 1}` : `set_integration:${spec}`, spec, kind: "set_integration",
    payload: { integration, push } }, now);
  return { rc: 0 };
}

// Integrate-only (queue-fixes D10): all the spec has left is its tests and merge. Its newest wait has step `integrate`
// (tests red before the merge), or was asked while it was integrating (a park raised by the integrate itself, or
// after it), or its PR is open and watched or merged (a `pr_watch` row, D12). An answer to such a parked spec is
// applied at once, and while it integrates it does not hold the turn.
function integrateOnly(db, spec) {
  if (db.prepare("SELECT 1 FROM steps WHERE spec=? AND kind='pr_watch' LIMIT 1").get(spec.id)) return true;
  const wait = db.prepare("SELECT step FROM waits WHERE spec=? ORDER BY asked_at DESC, rowid DESC LIMIT 1").get(spec.id);
  if (!wait) return false;
  if (wait.step === "integrate" || wait.step === "core:revert") return true; // a revert needs the main lock, never the turn
  const asked = db.prepare("SELECT json_extract(detail, '$.prev_state') AS prev FROM events WHERE spec=? AND kind='awaiting_you' ORDER BY seq DESC LIMIT 1").get(spec.id);
  return !!asked && asked.prev === "integrating";
}

// Every spec past `queued` that is neither parked nor done, in queue order.
const active = (db) => db.prepare("SELECT * FROM specs WHERE state NOT IN ('queued','done','awaiting_you') ORDER BY position, created_at").all();
// The grace of a parked spec (engine-hold-grace-wait): {wait, until} while `spec` keeps the turn for the open question
// it parked on, else null. The row is `desk_state` `turn_hold:<spec>`, written by the park and ended by the core's tick
// at `until`, so it holds across a restart. An answer, a drop or a forced end ends it at once.
const HOLD_KEY = "turn_hold:";
function graceOf(db, spec) {
  if (!spec || spec.state !== "awaiting_you" || spec.outcome !== null || dropPending(db, spec.id)) return null;
  const r = db.prepare("SELECT value FROM desk_state WHERE key=?").get(HOLD_KEY + spec.id);
  if (!r || !r.value) return null;
  const v = JSON.parse(r.value);
  const w = inbox.openWaitFor(db, spec.id);
  return w && w.id === v.wait ? v : null;
}
// The text `engine status` and a question card use: the minutes left, never below 1.
const graceText = (g, now) => `holding the queue: moves on in ${Math.max(1, Math.ceil((g.until - now) / 60))} min`;
// The parked spec that keeps the turn for its grace, but for the spec id `but`, or null.
const graceHolder = (db, but) => db.prepare("SELECT * FROM specs WHERE state='awaiting_you' ORDER BY position, created_at").all()
  .find((s) => s.id !== but && graceOf(db, s)) || null;
// The spec that has the turn, but for the spec id `but`, or null: an integrate-only spec that integrates is skipped,
// and with none at work a parked spec in its grace has it.
const atTurn = (db, but) => active(db).find((s) => s.id !== but && !(s.state === "integrating" && integrateOnly(db, s))) || graceHolder(db, but);
const ENDED_AT_PROMPT = ["worker_busy", "job_ended"]; // how a needs-you wait closes without the user
// Parked specs whose wait is answered and not applied yet, oldest answer first: a user answer stored while another
// spec held the turn, or a needs-you wait its worker ended. A pending drop outranks the answer, and `dropped` is no
// answer to apply: it is the wait of an accepted drop that has not ended the spec yet (core.js onDrop).
function held(db) {
  const out = [];
  for (const spec of db.prepare("SELECT * FROM specs WHERE state='awaiting_you' AND COALESCE(runner, 'engine') != 'lead'").all()) {
    if (inbox.openWaitFor(db, spec.id) || dropPending(db, spec.id)) continue;
    const wait = db.prepare("SELECT * FROM waits WHERE spec=? ORDER BY asked_at DESC, rowid DESC LIMIT 1").get(spec.id);
    if (!wait || wait.answered_at === null || wait.answer === "dropped") continue;
    if (!ENDED_AT_PROMPT.includes(wait.answer)) { // a user answer whose signal is written has its commands pending, not its turn
      const sig = db.prepare("SELECT json_extract(detail, '$.wait') AS wait FROM events WHERE spec=? AND kind='signal' ORDER BY seq DESC LIMIT 1").get(spec.id);
      if (sig && sig.wait === wait.id) continue;
    }
    out.push({ spec, wait });
  }
  return out.sort((x, y) => x.wait.answered_at - y.wait.answered_at);
}
// When the spec last left a park on an answer (its newest `signal` or `unparked` event), or 0.
const resumedAt = (db, spec) => db.prepare("SELECT MAX(ts) AS t FROM events WHERE spec=? AND kind IN ('signal','unparked')").get(spec).t || 0;
// Whether the spec at the turn gives it to a park answered at `answeredAt` (engine-desk-controls Part 4): an engine-run
// spec that has only planned or set up. It is `running` and no implement job of its has started. A spec that left a
// park on an answer of its own keeps the turn against an answer given before that: both were held then and the older
// one went first, so answered parks still go oldest answer first. An answer given after it resumed goes ahead of it.
const yields = (db, s, answeredAt) => (s.runner || "engine") !== "lead" && s.state === "running"
  && !db.prepare("SELECT 1 FROM jobs WHERE spec=? AND kind='implement' AND started_at IS NOT NULL LIMIT 1").get(s.id)
  && answeredAt > resumedAt(db, s.id);
// The job a yielding spec still runs (a refresh job): the turn passes when it ends, never before.
const runningJob = (db, spec) => db.prepare("SELECT * FROM jobs WHERE spec=? AND state='running' ORDER BY rowid LIMIT 1").get(spec) || null;
// The spec a held answer waits for to be done, but for the spec id `but`, or null: the spec at the turn unless it
// yields to the oldest held answer, the one the turn goes to. `engine status` and the desk's edited card name this
// one, so neither names a spec the answer goes ahead of.
const holder = (db, but) => {
  const s = atTurn(db, but);
  const first = held(db)[0];
  return s && !(first && yields(db, s, first.wait.answered_at)) ? s : null;
};

// Why `engine stop` may not end the engine now, or null when it may: a spec at work, integrating, planning or queued. The command
// and the core's drain ask the same question; parked and finished specs never refuse it.
function stopRefusal(db) {
  const s = db.prepare("SELECT id, state FROM specs WHERE state IN ('running', 'integrating', 'planning', 'queued') ORDER BY position, created_at LIMIT 1").get();
  return s ? `${s.id} is ${s.state}: stop ends an idle engine; skip or drop it first` : null;
}

// One tick, then the lead lines of whatever it wrote. A line that cannot be appended now is appended after a later
// tick (the cursor is the file itself); each failure is one stderr line.
async function publish(eng, project, err = (s) => process.stderr.write(s)) {
  try { lead.publish(project, eng.db); } catch (e) {
    try { err(`engine: lead lines: ${String((e && e.message) || e).split("\n")[0]}\n`); } catch (_) { /* stderr is gone */ }
  }
}
async function step(eng, project, err) {
  await eng.tick();
  await publish(eng, project, err);
}

// The loop of `engine start` and `engine resume`: ticks until nothing is runnable, no spec waits on the user and the
// core has written the queue's end (0), or the engine stopped on an internal error (1). While a spec is parked with
// nothing else to run, eng.finish() answers false and the loop idles at the tick's pace: the inbox, the desk, the timers
// and the stale_wait reminders go on, and an answer is applied by the next tick.
const stopBlocked = (eng) => !!stopRefusal(eng.db);
// alwaysOn (`engine start`): a finished queue does not end the loop. It goes on ticking, so the watchdog and the inbox
// run every tick, and onFinished() is called once for each queue_finished event (keyed on its seq); only a forced
// stop (0) or an internal error (1) ends it. Without alwaysOn (`engine resume`) the queue's end is the loop's end.
async function run(eng, { project, alwaysOn = false, onFinished = () => {} }) {
  const finSeq = () => eng.db.prepare("SELECT MAX(seq) AS s FROM events WHERE kind='queue_finished'").get().s || 0;
  let announced = alwaysOn ? finSeq() : 0;
  const announce = () => {
    const s = finSeq();
    if (s > announced) { announced = s; onFinished(); }
  };
  for (;;) {
    await step(eng, project);
    if (eng.halted) return 1;
    const forced = eng.stopAsked; // `engine stop`: end now, with the parked specs failed and their waits kept
    if (await eng.finish({ force: forced })) {
      if (alwaysOn) announce();
      if (forced || !alwaysOn) {
        if (forced) eng.recordStop(); // after queue_finished, before the last lead lines
        await publish(eng, project); // the queue finished line
        return 0;
      }
    } else if (alwaysOn) announce();
    if (eng.halted) { await publish(eng, project); return 1; }
    if (forced && stopBlocked(eng)) eng.cancelStop(); // a spec became active after the stop was accepted: the stop lapses
    await eng.wait();
  }
}

module.exports = { reportHooks, enqueue, done, drop, dropRefusal, planRefusal, planPending, dropPending, setIntegration, setIntegrationRefusal, integrateOnly, active, atTurn, HOLD_KEY, graceOf, graceText, ENDED_AT_PROMPT, held, yields, runningJob, holder, stopRefusal, openSpecs, unfinished, pendingEnqueue, step, run };
