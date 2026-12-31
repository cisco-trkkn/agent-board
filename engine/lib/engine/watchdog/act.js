"use strict";
// The watchdog's action executor: what a rule (or the user's answer to its question) decided is done here, through
// panes.js's seams, and every action that is carried out, refused or failed is one `watchdog` event
// { rule, pane | item, cond, action, target, text, ok[, outcome][, error][, skipped][, wait, option] }, its text
// redacted (redact.js).
//
//   type       one line typed into the pane `target`, then Enter
//   escape     one Escape key into the pane `target`
//   kill       `signal` (default SIGTERM) to each PID of `target` (a PID or a list), by PID only. With `log`
//              { window, bg_window, cmd, cap_s, elapsed_s }, each PID sent SIGTERM is one line of <state dir>/watch/kills.jsonl
//   close      panes.close: the verified close of the pane `target`
//   restart    panes.restart: that close, then the start (a teammate: one line to its lead)
//   ask        waits.ask: the user is asked once (options)
//   post       the line for the project's thread: the event's own feed line is the post, as written (feed.js)
//   tell_lead  one line typed into the lead of the subject's session (`target`: that lead's pane, when the rule knows it);
//              with no lead in the snapshot the event's feed line is all there is
//   awake      `tmux-ctl awake on --queue --lid`, or with `off` `tmux-ctl awake off` (a Discord lead's own hold stays);
//              the event's text is rule 10's line with the outcome
//   mcp        `/mcp reconnect plugin:discord:discord` (or `text`) typed into the pane `target`, then Enter
//   feed       nothing but the event
//   status     (an answer) the `engine status` lines of the item's spec, as a post
//   drop       (an answer) the spec's drop, through the queue's own drop row
//
// What the executor never does, whatever a rule says: act on a pane that is not in this project's snapshot (a pane id
// says nothing of whose pane it is now), type or Escape into a pane with a permission or question dialog open (the
// keys would answer the dialog), or signal a pane's root process as a run (it is never one: spec S1 anti-goal). The
// user's answer about a pane is carried out only while the pane holds the agent the question was about (same root
// PID; with none recorded, the same session id): a pane id outlives its agent. And only while the pane is in the state
// it was asked in: an agent that has since gone back to work is not the one the user answered about.
// A close or a restart of a pane with a dialog open skips the typed `/exit` (its Enter would accept the dialog) and
// goes straight to the close's own last step, the root PID.
// ctx: panes.js's seams ({ db, project, caps, clock, tmux, kill, launch, ... }), and { post(text, action), card(wait),
// status(spec) -> text, ctl(argv) -> { status, stdout, stderr } }.
const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const panes = require("../panes");
const { cleanEnv } = require("../env");
const paths = require("../paths");
const { redact } = require("../redact");
const waits = require("./waits");

const edb = new Proxy({}, { get: (_, k) => require("../db")[k] });

const KINDS = ["type", "escape", "kill", "close", "restart", "ask", "post", "tell_lead", "awake", "mcp", "feed"];
const ANSWER_KINDS = ["status", "drop"];             // only the user's answer does these
const BLOCKING = new Set(["close", "restart"]);       // awaited for up to a minute and more: they run last in a tick
const DIALOG = new Set(["permission", "question"]);
const MCP_LINE = "/mcp reconnect plugin:discord:discord";
const MCP_SETTLE_S = 0.3;   // the slash-command list needs a moment before Enter submits (learned from the former discord watchdog)

const firstLine = (s) => String(s || "").split("\n").map((l) => l.trim()).find(Boolean) || "";
const msg = (e) => firstLine(e && e.message ? e.message : e) || "failed";
const rowOf = (snap, pane) => (snap && snap.panes.find((p) => p.pane === pane)) || null;
const dialogAt = (snap, pane) => { const r = rowOf(snap, pane); return r && DIALOG.has(r.state) ? r.state : null; };
const KEYED = new Set(["type", "escape", "mcp"]);            // keys go into the target pane
const ON_PANE = new Set([...KEYED, "close", "restart"]);     // the target is a pane

// Why `action` must not touch its target pane, or null: the pane is not in the snapshot (for keys: or is gone), or
// it is an answer and the pane no longer holds the agent that was asked about, or is no longer in the state it was in.
function refusal(snap, action) {
  if (!ON_PANE.has(action.kind)) return null;
  const row = rowOf(snap, action.target);
  if (!row || (KEYED.has(action.kind) && row.state === "gone")) return `${action.target} is not in this project's snapshot`;
  const who = action.answer ? action.asked : null;
  if (!who) return null;
  const same = Number.isInteger(who.pid) ? row.pid === who.pid : who.session_id ? row.session_id === who.session_id : true;
  if (!same) return `${action.target} is no longer the agent that was asked about`;
  if (typeof who.state === "string" && who.state !== row.state) return `${action.target} was ${who.state} when asked, now ${row.state}`;
  return null;
}

// The tmux-ctl of this install, with a Claude session's variables removed: the default of the `ctl` seam.
function defaultCtl(argv) {
  const r = cp.spawnSync(process.env.TC_TMUX_CTL || path.resolve(__dirname, "../../../../bin/tmux-ctl"), argv, { env: cleanEnv(), encoding: "utf8", timeout: 60000 });
  return { status: r.error ? -1 : r.status, stdout: r.stdout || "", stderr: r.stderr || (r.error ? r.error.message : "") };
}

// The lead a line about `action` goes to: its own target, else the live lead of the subject's session, else the
// project's one live lead. null when the snapshot has none.
function leadFor(snap, action) {
  if (waits.isPane(action.target)) return action.target;
  const leads = snap.panes.filter((p) => p.role === "lead" && p.state !== "gone");
  const sub = rowOf(snap, String(action.subject));
  const same = sub ? leads.find((p) => p.session === sub.session) : null;
  return same ? same.pane : leads.length === 1 ? leads[0].pane : null;
}

// The kill log the queue report reads (queue_report.seenLines): one line per PID. A log that cannot be written is a
// warning: the signals have gone already, and their event must still say so.
function logKills(ctx, log, pids, now) {
  const { window, bg_window, cmd, cap_s, elapsed_s } = log;
  const at = new Date(now * 1000).toISOString();
  const lines = pids.map((pid) => `${JSON.stringify({ at, project: ctx.project, window, bg_window, pid, cmd: redact(cmd), cap_s, elapsed_s })}\n`);
  try {
    const file = path.join(paths.stateDir(), "watch", "kills.jsonl");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, lines.join(""));
  } catch (e) {
    (ctx.warn || ((m) => process.stderr.write(`watchdog: ${m}\n`)))(`kills.jsonl not written: ${msg(e)}`);
  }
}

// The context a close of `pane` runs in: the caller's, unless the pane has a dialog open. Then no key reaches that pane
// and the close does not wait on a `/exit` nobody typed.
function closeCtx(ctx, snap, pane) {
  if (!dialogAt(snap, pane)) return ctx;
  const tmux = panes.seam(ctx, "tmux");
  const quiet = Object.create(ctx);
  quiet.tmux = (argv) => (argv[0] === "send-keys" && argv[2] === pane ? { status: 0 } : tmux(argv));
  quiet.caps = { ...ctx.caps, r5_close_s: 0 };
  return quiet;
}

// Who a question about `subject` asks about: the pane's root PID, session id and state in this snapshot.
function identity(snap, subject) {
  const row = waits.isPane(subject) ? rowOf(snap, String(subject)) : null;
  return row ? { pid: Number.isInteger(row.pid) ? row.pid : null, session_id: row.session_id || null, state: row.state } : null;
}

// One ask, and its firing when it is a new one (an ask that asks nothing is no firing). Synchronous: swap.js asks through it.
function ask(ctx, snap, action, now) {
  const a = waits.ask(ctx, action, now, identity(snap, action.subject));
  if (a.created) record(ctx, action, { ok: true, wait: a.id });
  return a;
}

// The spec an item is about (`spec:<id>`), or the action's own.
const specOf = (action) => action.spec || (String(action.subject).startsWith("spec:") ? String(action.subject).slice("spec:".length) : null);

async function statusText(ctx, spec) {
  if (ctx.status) return String(await ctx.status(spec));
  const out = [];
  const io = { out: (s) => out.push(s), err: (s) => out.push(String(s).trimEnd()), cwd: process.cwd() };
  // the CLI's own status lines, read in this process (its own connection to the database)
  await require("../cli").main(["status", spec, "--project", ctx.project], io);
  return out.join("\n");
}

// Carries out one action. -> { ok, text?, outcome?, error?, skipped?, ... }: what its event says. Never throws.
async function execute(ctx, snap, action, now) {
  const clock = panes.seam(ctx, "clock");
  const tmux = panes.seam(ctx, "tmux");
  const target = action.target;
  try {
    const no = refusal(snap, action);
    if (no) return { ok: false, skipped: no };
    switch (action.kind) {
      case "type": {
        const d = dialogAt(snap, target);
        if (d) return { ok: false, skipped: `${target} has a ${d} dialog open` };
        panes.typeLine(ctx, target, String(action.text));
        return { ok: true };
      }
      case "escape": {
        const d = dialogAt(snap, target);
        if (d) return { ok: false, skipped: `${target} has a ${d} dialog open` };
        tmux(["send-keys", "-t", target, "Escape"]);
        return { ok: true };
      }
      case "mcp": {
        const d = dialogAt(snap, target);
        if (d) return { ok: false, skipped: `${target} has a ${d} dialog open` };
        tmux(["send-keys", "-t", target, "-l", action.text && String(action.text).startsWith("/") ? String(action.text) : MCP_LINE]);
        await clock.sleep(MCP_SETTLE_S);
        tmux(["send-keys", "-t", target, "Enter"]);
        return { ok: true };
      }
      case "kill": {
        const kill = panes.seam(ctx, "kill");
        const roots = new Set(snap.panes.map((p) => p.pid).filter((p) => Number.isInteger(p)));
        const pids = (Array.isArray(target) ? target : [target]).map(Number).filter((p) => Number.isInteger(p) && p > 1);
        const mine = pids.filter((p) => !roots.has(p));
        const refused = pids.filter((p) => roots.has(p));
        const signal = action.signal || "SIGTERM";
        for (const pid of mine) kill(pid, signal);
        if (action.log && signal === "SIGTERM" && mine.length) logKills(ctx, action.log, mine, now);
        return { ok: mine.length > 0, pids: mine, ...(refused.length ? { skipped: `a pane's root process is never killed as a run: ${refused.join(", ")}` } : {}) };
      }
      case "close": {
        const c = await panes.close(closeCtx(ctx, snap, target), target, now);
        return { ok: c.verified, outcome: c.outcome };
      }
      case "restart": {
        const r = await panes.restart(closeCtx(ctx, snap, target), target, now, { reason: action.reason });
        if ("asked" in r) return r.asked ? { ok: true, outcome: "asked_lead", lead: r.lead } : { ok: false, skipped: r.held };
        return { ok: r.verified, outcome: r.outcome, ...(r.pane ? { new_pane: r.pane } : {}) };
      }
      case "ask": {
        const a = waits.ask(ctx, action, now, identity(snap, action.subject));
        return a.created ? { ok: true, wait: a.id } : { ok: false, quiet: true }; // already asked, or its spec is parked: no firing
      }
      case "post":
        if (ctx.post) ctx.post(String(action.text), action);
        return { ok: true };
      case "tell_lead": {
        const lead = leadFor(snap, action);
        if (!lead) return { ok: true, outcome: "feed" };
        const lrow = rowOf(snap, lead);
        if (!lrow || lrow.state === "gone") return { ok: false, skipped: `${lead} is not in this project's snapshot` };
        const d = dialogAt(snap, lead);
        if (d) return { ok: false, skipped: `the lead (${lead}) has a ${d} dialog open` };
        panes.typeLine(ctx, lead, String(action.text));
        return { ok: true, lead };
      }
      case "awake": {
        const r = (ctx.ctl || defaultCtl)(action.off ? ["awake", "off"] : ["awake", "on", "--queue", "--lid"]) || { status: -1 };
        const did = action.off ? "release" : "re-take";
        return r.status === 0 ? { ok: true, text: `awake hold ${action.off ? "released" : "re-taken"}: ${firstLine(r.stdout)}` }
          : { ok: false, text: `awake hold ${did} failed: ${firstLine(r.stderr) || firstLine(r.stdout) || `exit ${r.status}`}` };
      }
      case "feed":
        return { ok: true };
      case "status": {
        const spec = specOf(action);
        if (!spec) return { ok: false, error: `${action.subject} names no spec` };
        const text = await statusText(ctx, spec);
        if (ctx.post) ctx.post(text, action);
        return { ok: true, text, as: "post", spec };
      }
      case "drop": {
        const spec = specOf(action);
        if (!spec) return { ok: false, error: `${action.subject} names no spec` };
        const r = require("../queue").drop(ctx.db, spec, String(action.text), now);
        // a refusal replaces the action's `dropped: ...` text, which the feed line shows before any error
        return r.rc === 0 ? { ok: true, spec } : { ok: false, error: r.msg, text: `drop refused: ${r.msg}`, spec };
      }
      default:
        return { ok: false, error: `unknown action kind ${action.kind}` };
    }
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

// One action, carried out and recorded. -> its result. A quiet result (an ask that asked nothing) writes no event.
async function run(ctx, snap, action, now) {
  const res = await execute(ctx, snap, action, now);
  if (!res.quiet) record(ctx, action, res);
  return res;
}

// The `watchdog` event of one action. `res.as` renames the action (a status answer is a post), `res.text` replaces the
// action's text (an outcome line).
function record(ctx, action, res) {
  const { text: resText, as, quiet: _q, spec: resSpec, ...rest } = res;
  for (const k of ["error", "skipped"]) if (typeof rest[k] === "string") rest[k] = redact(rest[k]);
  const t = panes.seam(ctx, "clock").now();
  edb.event(ctx.db, { kind: "watchdog", spec: action.spec || resSpec || null, ts: t, rule: action.rule, ...waits.who(action.subject), cond: action.cond,
    action: as || action.kind, target: action.target === undefined ? null : action.target, text: redact(resText !== undefined ? resText : String(action.text || "")),
    ...(action.wait ? { wait: action.wait, option: action.option } : {}), ...rest });
}

module.exports = { execute, run, record, ask, KINDS, ANSWER_KINDS, BLOCKING, MCP_LINE };
