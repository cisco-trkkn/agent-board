"use strict";
// Best-effort mirror of engine events to the board feed (spec Addition: publish to the feed).
const fs = require("node:fs");
const path = require("node:path");
const paths = require("./paths");
const { redact } = require("./redact");

const CRITICAL = new Set(["fail_spec", "engine_error"]);
const DECISION = new Set(["park", "awaiting_you", "stale_wait", "watch_ask"]);
const PROGRESS = new Set(["job_done", "review", "integrated", "spec_done", "spec_dropped", "drop_refused",
  "engine_paused", "engine_resumed", "usage_resumed",
  "usage_threshold"]);
const AS_WRITTEN = new Set(["stale_wait", "engine_paused", "engine_resumed", "usage_resumed", "usage_threshold"]);

// A watchdog firing is a progress line (one row per firing, with its rule number), but for an ask: the ask's own
// `watch_ask` line is the one that reaches the user.
function tier(event, detail = {}) {
  if (event.kind === "watchdog") return detail.action === "ask" ? "routine" : "progress";
  if (CRITICAL.has(event.kind)) return "critical";
  if (DECISION.has(event.kind)) return "decision";
  if (PROGRESS.has(event.kind)) return "progress";
  return "routine";
}

function specName(spec) {
  if (!spec) return "";
  return path.basename(String(spec).split("#")[0]).replace(/\.md$/, "");
}

function summary(detail) {
  for (const k of ["text", "question", "reason", "error", "key"]) {
    if (typeof detail[k] === "string" && detail[k]) return detail[k];
  }
  return "";
}

// Every line's text is redacted (redact.js) before any cut: a command with a secret in it never reaches the feed whole,
// and a secret that straddles the cut is not left as a prefix no pattern matches. A card's own text is what Discord shows.
const flatten = (s) => redact(String(s === undefined || s === null ? "" : s).replace(/\s+/g, " ").trim());

// A desk event carrying a card becomes a `card` line (src desk, tier routine: the board's feed relay posts nothing for it;
// the bridge reads card lines itself). With the desk on, an engine awaiting_you line is routine too: its question card
// replaces it, and so is a watchdog ask's (`watch_ask`).
// A spec with a thread (S3 b threads): the key goes into refs.thread_key and these progress lines exist, kept as written.
const THREAD_LINES = {
  plan_asked: () => "The lead is writing the plan",
  spec_started: (about) => (about.tasks === undefined ? "Started" : `Started, ${about.tasks} tasks`),
  lead_turn: () => "The lead is running this spec",
};
function threadLine(event, detail, about) {
  if (!about.thread) return null;
  if (THREAD_LINES[event.kind]) return THREAD_LINES[event.kind](about);
  if (about.leadRun && (event.kind === "spec_done" || event.kind === "fail_spec")) return `Finished: ${detail.outcome}`;
  return null;
}

// What a line needs to know of its event's spec, for one that has a thread ({} for every other). `said`: the thread heard
// this end already (threads.planStopped, the stop of a spec that waited for its plan and never started). A thread deleted
// in Discord heard nothing.
function about(db, event) {
  const spec = event.spec ? db.prepare("SELECT thread, runner, plan FROM specs WHERE id=?").get(event.spec) : null;
  if (!spec || !spec.thread) return {};
  const has = (kind) => !!db.prepare("SELECT 1 FROM events WHERE spec=? AND kind=? LIMIT 1").get(event.spec, kind);
  const said = (event.kind === "spec_dropped" || event.kind === "fail_spec") && spec.runner === "engine" && !has("spec_started")
    && (!spec.plan || has("plan_asked"))
    && db.prepare("SELECT note FROM threads WHERE key=?").get(spec.thread)?.note !== require("../threads").DELETED;
  return { thread: spec.thread, leadRun: spec.runner === "lead", said };
}

function line(project, event, opts = {}) {
  let detail = event.detail;
  if (typeof detail === "string") { try { detail = JSON.parse(detail); } catch (_) { detail = {}; } }
  detail = detail && typeof detail === "object" ? detail : {};
  if (event.kind === "desk" && detail.card && typeof detail.card === "object") {
    const card = typeof detail.card.text === "string" ? { ...detail.card, text: redact(detail.card.text) } : detail.card;
    return { ts: event.ts, src: "desk", project, spec: "", kind: "card", tier: "routine", text: flatten(detail.card.text), refs: {}, card };
  }
  const s = summary(detail);
  const asked = event.kind === "awaiting_you" || event.kind === "watch_ask";
  // Every line keeps its whole text: the board's relay shapes each post and moves overflow to a detail file.
  // A stale_wait (queue-fixes D14) and the pause lines are kept as written.
  const written = threadLine(event, detail, opts);
  let flat;
  if (written !== null) flat = flatten(written);
  else if (AS_WRITTEN.has(event.kind)) flat = flatten(s);
  else if (event.kind === "watchdog") {
    // a post is the line itself, as the rule wrote it (rule 7's text); any other firing names its rule, action and subject
    const who = detail.pane || detail.item || "";
    flat = detail.action === "post" ? flatten(s) : flatten(`watchdog rule ${detail.rule} ${detail.action}${who ? ` ${who}` : ""}${s ? `: ${s}` : ""}`);
  } else flat = flatten(`${event.kind}${s ? ": " + s : ""}`);
  const refs = event.job ? { run: event.job } : {};
  if (event.kind === "watchdog" && detail.rule !== undefined) refs.rule = detail.rule;
  if (opts.thread) refs.thread_key = opts.thread;
  let level = asked && paths.deskOn(project) ? "routine" : tier(event, detail);
  if (opts.said) level = "routine";
  else if (written !== null && level === "routine") level = "progress";
  return {
    ts: event.ts, src: "engine", project, spec: specName(event.spec), kind: event.kind,
    tier: level, text: flat, refs,
  };
}

// The watchdog's heartbeat (spec S1, settled point 1): one routine line per watchdog tick, in the feed file only.
function beat(project, ts, n, panes) {
  return { ts, src: "engine", project, spec: "", kind: "watchdog_beat", tier: "routine", text: `tick ${n} panes ${panes}`, refs: {} };
}

function append(project, row) {
  try {
    const p = paths.feedPath(project);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.appendFileSync(p, JSON.stringify(row) + "\n");
  } catch (_) { /* best effort, never fails the job */ }
}

function publish(project, event, opts) {
  let row;
  try { row = line(project, event, opts); } catch (_) { return; }
  append(project, row);
}

module.exports = { publish, line, about, beat, append };
