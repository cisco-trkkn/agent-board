"use strict";
// The evidence an ask carries (engine queue fixes D2, D11, D13): the failing jobs of a project test run, the one rerun's
// result, the log paths and the recommendation, in one question under QUESTION_MAX characters (one Discord message).
// Pure: no I/O.

const QUESTION_MAX = 1500;
const SUMMARY = /^FAIL (\d+)\/(\d+): (.*)$/;
const JOB_LINE = /^FAIL (\S+) \(\d+s\)/;

// The job names of all.zsh's final `FAIL <n>/<total>: <a>, <b>` line, or null when the output has none.
function summaryJobs(output) {
  const line = String(output || "").split("\n").map((l) => l.trim()).reverse().find((l) => SUMMARY.test(l));
  if (!line) return null;
  const names = SUMMARY.exec(line)[3].split(", ").map((s) => s.trim()).filter(Boolean);
  return names.length ? names : null;
}

// The failing jobs for a question: the `FAIL <name> (<s>s)` lines of all.zsh, else the output's last 10 lines.
function failing(output) {
  const lines = String(output || "").split("\n");
  const names = [...new Set(lines.map((l) => JOB_LINE.exec(l.trim())).filter(Boolean).map((m) => m[1]))];
  return names.length ? { jobs: names } : { tail: lines.filter((l) => l.trim()).slice(-10) };
}

// The rerun command for the failed jobs: `{jobs}` becomes `--job <name>` per job (names single-quoted for zsh -c).
const quote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
const rerunArgv = (template, jobs) => String(template).replace("{jobs}", jobs.map((j) => `--job ${quote(j)}`).join(" "));

// The park question: `base`, then what failed, the rerun, the logs and the recommendation. d = {command, rc, log,
// failed: {jobs}|{tail}, rerun: {state: "still_red", log} | {state: "none", why}}; rec = {option, why, confidence}.
function question(base, d, rec) {
  const parts = [base];
  if (d.command) parts.push(`command: ${d.command} (rc ${d.rc === undefined || d.rc === null ? "none" : d.rc})`);
  const f = d.failed || {};
  const logs = [d.log, d.rerun && d.rerun.log].filter(Boolean);
  const rerun = !d.rerun ? null : d.rerun.state === "still_red" ? `rerun: still red alone (${d.rerun.log})` : `rerun: no rerun: ${d.rerun.why}`;
  const tailParts = [rerun, logs.length ? `logs: ${logs.join(", ")}` : null,
    rec ? `I recommend ${rec.option} (${rec.confidence}): ${rec.why}` : null].filter(Boolean);
  const room = QUESTION_MAX - [...parts, ...tailParts].join(" — ").length - 3 - "failing: ".length;
  let what = "";
  if (f.jobs) {
    const kept = [];
    for (const j of f.jobs) {
      const more = f.jobs.length - kept.length - 1;
      const next = [...kept, j].join(", ") + (more > 0 ? `, … and ${more} more` : "");
      if (next.length > room) break;
      kept.push(j);
    }
    const rest = f.jobs.length - kept.length;
    what = `failing: ${kept.join(", ")}${rest ? `${kept.length ? ", " : ""}… and ${rest} more` : ""}`;
  } else if (f.tail) {
    what = `last lines: ${f.tail.join(" | ")}`;
    if (what.length > room + "failing: ".length) what = `${what.slice(0, Math.max(0, room + "failing: ".length - 1))}…`;
  }
  const out = [...parts, ...(what ? [what] : []), ...tailParts].join(" — ");
  return out.length > QUESTION_MAX ? `${out.slice(0, QUESTION_MAX - 1)}…` : out;
}

module.exports = { QUESTION_MAX, summaryJobs, failing, rerunArgv, question };
