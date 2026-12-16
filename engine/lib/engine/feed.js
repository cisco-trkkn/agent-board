"use strict";
// Best-effort mirror of engine events to the board feed (spec Addition: publish to the feed).
const fs = require("node:fs");
const path = require("node:path");
const paths = require("./paths");

const CRITICAL = new Set(["fail_spec", "engine_error"]);
const DECISION = new Set(["park", "awaiting_you", "stale_wait"]);
const PROGRESS = new Set(["job_done", "review", "integrated", "spec_done", "spec_dropped", "drop_refused",
  "engine_paused", "engine_resumed", "usage_resumed",
  "usage_threshold"]);
const AS_WRITTEN = new Set(["stale_wait", "engine_paused", "engine_resumed", "usage_resumed", "usage_threshold"]);

function tier(event) {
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

// A desk event carrying a card becomes a `card` line (src desk, tier routine: the board's feed relay posts nothing for it;
// the bridge reads card lines itself). With the desk on, an engine awaiting_you line is routine too: its question card replaces it.
function line(project, event) {
  let detail = event.detail;
  if (typeof detail === "string") { try { detail = JSON.parse(detail); } catch (_) { detail = {}; } }
  detail = detail && typeof detail === "object" ? detail : {};
  if (event.kind === "desk" && detail.card && typeof detail.card === "object") {
    return { ts: event.ts, src: "desk", project, spec: "", kind: "card", tier: "routine",
      text: String(detail.card.text || "").replace(/\s+/g, " ").trim().slice(0, 300), refs: {}, card: detail.card };
  }
  const s = summary(detail);
  // Some lines are posted whole (the bridge cuts a post at Discord's limit): a stale_wait (queue-fixes D14) and the
  // pause lines, as written, and an awaiting_you, whose evidence and answer command are the ask (D13).
  const asWritten = AS_WRITTEN.has(event.kind);
  const flat = (asWritten ? s : `${event.kind}${s ? ": " + s : ""}`).replace(/\s+/g, " ").trim();
  const text = asWritten || event.kind === "awaiting_you" ? flat : flat.slice(0, 300);
  return {
    ts: event.ts, src: "engine", project, spec: specName(event.spec), kind: event.kind,
    tier: event.kind === "awaiting_you" && paths.deskOn(project) ? "routine" : tier(event), text,
    refs: event.job ? { run: event.job } : {},
  };
}

function publish(project, event) {
  try {
    const p = paths.feedPath(project);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.appendFileSync(p, JSON.stringify(line(project, event)) + "\n");
  } catch (_) { /* best effort, never fails the job */ }
}

module.exports = { publish, line };
