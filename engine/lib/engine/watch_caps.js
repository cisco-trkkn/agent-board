"use strict";
// The watchdog's timers (spec S1 goal 2): the `watchdog` section of docs/superpowers/run-caps.json, over these defaults.
const fs = require("node:fs");
const path = require("node:path");

const DEFAULTS = Object.freeze({
  tick_s: 15,
  r1_idle_s: 900, r1_ask_s: 900,
  r2_teammate_s: 1800,
  r3_warn_s: 900, r3_escape_s: 1800, r3_ask_s: 3600,
  r4_flat_samples: 2, r4_flat_s: 120, r4_kill_grace_s: 10,
  r5_close_s: 30,
  r6_transcript_s: 60,
  r8_progress_s: 3600,
  r9_mcp_s: 120,
  swap_soft_tokens: 250000, swap_hard_tokens: 350000, swap_dialog_s: 900,
  // idea threads (S3 b): at most t_max open at once; idle, summary, delivery, start, no-lead and plan limits
  t_max: 3, t_idle_s: 3600, t_summary_s: 300, t_deliver_s: 30, t_deliver_tries: 3, t_start_s: 300, t_lead_gone_s: 300, t_plan_s: 7200,
});

function capsFile(repo) { return path.join(repo, "docs", "superpowers", "run-caps.json"); }

// -> { ...DEFAULTS, ...valid overrides }. A missing or unreadable file, or a key whose value is not a positive number, keeps
// the default; tick_s is capped at 30 (rule 5's 30 s must mean something).
function load(file) {
  let w = {};
  try { w = JSON.parse(fs.readFileSync(file, "utf8")).watchdog || {}; } catch (_) { w = {}; }
  const out = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) {
    const v = w[k];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = v;
  }
  out.tick_s = Math.min(out.tick_s, 30);
  return out;
}

module.exports = { DEFAULTS, capsFile, load };
