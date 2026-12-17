"use strict";
// The watchdog (spec S1 goal 2): one rule table, run on the engine's tick. A tick reads the pane snapshot once, adopts
// its panes, runs each registered rule as a pure function of that snapshot and its own timers, carries out what the
// user's answers and then the rules decided (act.js), and writes the heartbeat. The context swap (swap.js) runs at its
// end. An answer is read after the rules have run: one whose condition a rule cleared on this tick is not acted on.
//
//   register(rule) -> unregister()   rule = { n: 1..10, check(snap, mem, now, caps, ctx) -> Action[] }
//   tick(ctx, now) -> null | { tick, panes, actions }
//   lastFiring(db, rule, subject)    the detail of a rule's last `watchdog` event for a subject, or null
//
// Action = { subject, cond, kind, target, text, options? } (act.js lists the kinds; `rule` is always the rule's own n).
// `subject` is what the firing is about: a pane id, or an item such as `spec:<id>`. `cond` names the condition, and
// (rule, subject, cond) is the key of the rule's timer and of its question to the user.
//
// mem is the rule's view of its own watch_timers rows:
//   get(subject, cond) -> { since, stage, data } | null     set(subject, cond, { since, stage, data })
//   drop(subject, cond)     clear(subject, cond): the condition is over (the timer goes and its question is cleared,
//   so a later return asks again)     list() -> [{ subject, cond, since, stage, data }]
// Its writes are buffered, read back within the tick, and committed after the tick's actions have run: a rule
// advances its timer's `stage` with the action it returns, and that stage is what keeps a firing from repeating. An
// engine that dies between an action and the commit repeats that action once (never loses one). A rule that throws
// keeps none of its writes and none of its actions. The stage is committed whether or not the action took effect (a
// nudge refused for an open dialog is not sent later): a rule whose next step depends on how the last one ended
// reads it with lastFiring.
//
// One engine per project (the lock) means no two ticks at once; an out-of-order snapshot is ignored by snapshot.js.
// While the project is over its usage limit (snap.limit_hold) rules 1-3 are not run and their timers are dropped, so
// time under the hold counts toward nothing: when it lifts each of them starts from stage 0 on what it sees then,
// and no Escape lands on an agent the moment its limit is over. Every Escape, from any rule or answer, is dropped
// under the hold, not kept for later. Of the user's answers only what types into the pane (a nudge) is dropped with
// it; a close or a restart still runs.
//
// A close or a restart is awaited (up to 2 x r5_close_s + 2 x r4_kill_grace_s), and the snapshot is that old when
// it is over: they run last in a tick, each one after the first on a snapshot read again, and the swap is left to
// the next tick. The engine's own tick (inbox, holds, jobs) waits for them.
const pt = require("../panetable");
const panes = require("../panes");
const snapshot = require("../snapshot");
const feed = require("../feed");
const act = require("./act");
const waits = require("./waits");
const leadState = require("../lead_state");

const edb = new Proxy({}, { get: (_, k) => require("../db")[k] });

const HELD_RULES = new Set([1, 2, 3]);
const registry = new Map();   // n -> rule

function register(rule) {
  if (!rule || !Number.isInteger(rule.n) || rule.n < 1 || rule.n > 10) throw new Error("a watchdog rule needs a number n in 1..10");
  if (typeof rule.check !== "function") throw new Error(`watchdog rule ${rule.n} needs a check function`);
  registry.set(rule.n, rule);
  return () => { if (registry.get(rule.n) === rule) registry.delete(rule.n); };
}
const rules = () => [...registry.values()].sort((a, b) => a.n - b.n);

// ---- mem: a rule's buffered view of its timers ---------------------------------------------------------------

const keyOf = (subject, cond) => `${subject}\0${cond}`;
const shape = (r) => ({ since: r.since, stage: r.stage ?? 0, data: r.data ?? null });

function memFor(db, n) {
  const buf = new Map();   // key -> { subject, cond, row | null }
  const ops = [];          // in the order written
  const view = {
    get(subject, cond) {
      const b = buf.get(keyOf(subject, cond));
      if (b) return b.row ? { ...b.row } : null;
      const r = pt.timer(db, n, String(subject), cond);
      return r ? shape(r) : null;
    },
    set(subject, cond, v = {}) {
      const row = shape({ since: v.since ?? null, stage: v.stage, data: v.data });
      buf.set(keyOf(subject, cond), { subject: String(subject), cond, row });
      ops.push({ op: "set", subject: String(subject), cond, row });
    },
    drop(subject, cond) {
      buf.set(keyOf(subject, cond), { subject: String(subject), cond, row: null });
      ops.push({ op: "drop", subject: String(subject), cond });
    },
    clear(subject, cond) {
      buf.set(keyOf(subject, cond), { subject: String(subject), cond, row: null });
      ops.push({ op: "clear", subject: String(subject), cond });
    },
    list() {
      const out = new Map();
      for (const r of db.prepare("SELECT subject, cond, since, stage, data FROM watch_timers WHERE rule=? ORDER BY since, subject, cond").all(n)) out.set(keyOf(r.subject, r.cond), { subject: r.subject, cond: r.cond, ...shape(r) });
      for (const [k, b] of buf) { if (b.row) out.set(k, { subject: b.subject, cond: b.cond, ...b.row }); else out.delete(k); }
      return [...out.values()];
    },
  };
  const commit = (now) => {
    for (const o of ops) {
      if (o.op === "set") pt.setTimer(db, n, o.subject, o.cond, o.row);
      else {
        pt.dropTimer(db, n, o.subject, o.cond);
        if (o.op === "clear") waits.clear(db, n, o.subject, o.cond, now);
      }
    }
  };
  const cleared = () => ops.filter((o) => o.op === "clear").map((o) => keyOf(o.subject, o.cond));
  return { view, commit, cleared, dirty: () => ops.length > 0 };
}

// ---- the tick --------------------------------------------------------------------------------------------------

const warner = (ctx) => ctx.warn || ((m) => process.stderr.write(`watchdog: ${m}\n`));
const line = (e) => String(e && e.message ? e.message : e).split("\n")[0];

// A rule's actions, checked: each is the rule's own, of a known kind, about a subject.
function checked(rule, list, warn) {
  const out = [];
  for (const a of Array.isArray(list) ? list : []) {
    if (!a || typeof a !== "object" || !act.KINDS.includes(a.kind)) { warn(`rule ${rule.n}: an action of unknown kind ${a && a.kind} is dropped`); continue; }
    if (a.subject === undefined || a.subject === null || a.subject === "") { warn(`rule ${rule.n}: a ${a.kind} action with no subject is dropped`); continue; }
    out.push({ ...a, rule: rule.n, subject: String(a.subject), cond: a.cond === undefined || a.cond === null ? "" : String(a.cond) });
  }
  return out;
}

// Dropped under a usage-limit hold: what rules 1-3 decided, every Escape, and an answer's own typing.
const held = (a) => a.kind === "escape" || (a.answer ? a.kind === "type" : HELD_RULES.has(a.rule));

// One engine tick. -> null when the watchdog did not run (under tick_s since its last run, no snapshot, or another
// project's), else { tick, panes, actions }.
async function tick(ctx, now) {
  const st = ctx._wd || (ctx._wd = { last: -Infinity, n: 0 });
  if (now - st.last < ctx.caps.tick_s) return null;
  st.last = now;
  const warn = warner(ctx);
  const key = `wd-${st.n + 1}@${now}`;
  ctx.tick = key;   // the key the snapshot is cached under: one read for everything this tick does (but after a close)
  const snap = snapshot.read(ctx, now);
  if (!snap) return null;   // snapshot.js said why: no rule runs on no snapshot
  if (snap.project !== ctx.project) { warn(`the snapshot is ${snap.project}'s, not ${ctx.project}'s: nothing is done on it`); return null; }
  st.n += 1;
  const db = ctx.db;
  snapshot.adopt(db, snap, now);
  ctx.ask = (action, at) => act.ask(ctx, snap, action, at);   // swap.js asks through the same path: one wait, one card, one firing
  if (snap.limit_hold) db.prepare(`DELETE FROM watch_timers WHERE rule IN (${[...HELD_RULES].join(",")})`).run();

  // the rules
  const mems = [];
  const ruled = [];          // [{ action }]: queued after the answers
  const clearedNow = new Set();   // rule + subject + cond a rule cleared on this tick (committed only after the actions)
  for (const rule of ctx.rules || rules()) {
    if (snap.limit_hold && HELD_RULES.has(rule.n)) continue;
    const mem = memFor(db, rule.n);
    let list;
    try { list = rule.check(snap, mem.view, now, ctx.caps, ctx); } catch (e) { warn(`rule ${rule.n}: ${line(e)}`); continue; }
    for (const action of checked(rule, list, warn)) ruled.push({ action });
    for (const k of mem.cleared()) clearedNow.add(`${rule.n}\0${k}`);
    mems.push(mem);
  }

  // what the user answered since the last tick
  const queue = [];   // [{ action, done? }]
  const answered = new Set();   // kind + target: one answer for a pane with two questions is one close, one line
  for (const { wait, option } of waits.pending(db)) {
    const todo = waits.actionsFor(wait, option, waits.asked(db, wait.id));
    if ((wait.cleared_at !== null || clearedNow.has(`${wait.rule}\0${keyOf(wait.subject, wait.cond)}`)) && todo.length) {
      // the rule said the condition is over (the agent went back to work) before the engine got to the answer
      act.record(ctx, todo[0], { ok: false, skipped: "the condition cleared before the answer was acted on" });
      waits.finish(db, wait);
      continue;
    }
    const fresh = todo.filter((a) => { const k = `${a.kind}\0${a.target}`; if (answered.has(k)) return false; answered.add(k); return true; });
    if (!fresh.length) { waits.finish(db, wait); continue; }
    fresh.forEach((action, i) => queue.push({ action, done: i === fresh.length - 1 ? () => waits.finish(db, wait) : null }));
  }
  queue.push(...ruled);

  // the actions: what is awaited (a close, a restart) last, so nothing is typed from a snapshot a close made old
  let done = 0;
  let closes = 0;     // closes and restarts run: after the first the snapshot no longer says what the panes are
  let cur = snap;
  const order = [...queue.filter((q) => !act.BLOCKING.has(q.action.kind)), ...queue.filter((q) => act.BLOCKING.has(q.action.kind))];
  for (const q of order) {
    if (snap.limit_hold && held(q.action)) {
      if (q.action.answer) act.record(ctx, q.action, { ok: false, skipped: "usage limit hold" });   // the user is told why nothing came of the answer
    } else {
      if (act.BLOCKING.has(q.action.kind)) {
        if (closes > 0) {
          // a dialog may have opened, or the pane gone, while the last close was awaited
          ctx.tick = `${key}+${closes}`;
          const again = snapshot.read(ctx, panes.seam(ctx, "clock").now());
          cur = again && again.project === ctx.project ? again : null;
        }
        closes += 1;
        if (!cur) {
          // no snapshot to act on: an answer stays for the next tick, a rule's action is recorded as not done
          if (q.action.answer) continue;
          act.record(ctx, q.action, { ok: false, skipped: "no snapshot after a close in this tick" });
          continue;
        }
      }
      try { const r = await act.run(ctx, cur, q.action, now); if (!r.quiet) done += 1; } catch (e) { warn(`rule ${q.action.rule} ${q.action.kind}: ${line(e)}`); }
    }
    if (q.done) q.done();
  }
  const closed = closes > 0;

  if (mems.some((m) => m.dirty())) edb.tx(db, () => { for (const m of mems) m.commit(now); });

  waits.sweepCards(ctx);
  feed.append(ctx.project, feed.beat(ctx.project, now, st.n, snap.panes.length));
  // lead-state.json for the Discord bridge. A state a close of this tick made old is corrected on the next.
  try { leadState.tick(ctx, snap, now); } catch (e) { warn(`lead_state: ${line(e)}`); }

  // the context swap: last, and only on a snapshot no close of this tick made old (the next tick's is seconds away)
  if (ctx.swap !== false && !closed) {
    try { await require("../swap").tick(ctx, now); } catch (e) { warn(`swap: ${line(e)}`); }
  }
  return { tick: st.n, panes: snap.panes.length, actions: done };
}

// How a rule's last firing for a subject ended: the detail of its newest `watchdog` event ({ action, ok, outcome, error,
// skipped, text, ... }), or null. For a rule whose next step depends on it (a restart that failed, a re-take that failed).
function lastFiring(db, rule, subject) {
  const col = waits.isPane(subject) ? "$.pane" : "$.item";
  const e = db.prepare(`SELECT detail FROM events WHERE kind='watchdog' AND json_extract(detail, '$.rule')=? AND json_extract(detail, '${col}')=? ORDER BY seq DESC LIMIT 1`).get(rule, String(subject));
  if (!e) return null;
  try { const d = JSON.parse(e.detail); delete d.rows; return d; } catch (_) { return null; }
}

module.exports = { register, rules, tick, lastFiring, memFor };
