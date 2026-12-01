"use strict";
// The evidence an ask carries (engine queue fixes D2, D11, D13): the failing jobs of a project test run, the one rerun's
// result, the log paths and the recommendation, in one question under QUESTION_MAX characters (one Discord message).
// Pure: no I/O.

const QUESTION_MAX = 1500;
// The free text of a question (a ruling, a verify command, a recommendation's why) is cut, so the evidence has room.
const BASE_MAX = 400;
const COMMAND_MAX = 160;
const WHY_MAX = 250;
const clip = (s, max) => (String(s).length > max ? `${String(s).slice(0, max - 1)}…` : String(s));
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

// all.zsh's line for an argument it does not take: an all.zsh from before `--job` prints it and exits 2.
const USAGE = /^usage: all\.zsh /m;

// Whether a red rerun of `jobs` ran them, from its output and exit status: -> {ran: true} when one of all.zsh's result
// lines (`FAIL <job> (<s>s)`, or the final `FAIL <n>/<total>: …`) names one of them, else {ran: false, why}. all.zsh
// prints those lines only after its jobs end, so a runner that was killed names none. A job line is looked for first: a
// failed job's own log tail may hold a usage line.
function rerunRan(output, jobs, rc) {
  const named = [...(failing(output).jobs || []), ...(summaryJobs(output) || [])];
  if (named.some((n) => jobs.includes(n))) return { ran: true };
  if (rc === 2 && USAGE.test(String(output || ""))) return { ran: false, why: "the branch's all.zsh does not take --job (usage, rc 2)" };
  return { ran: false, why: "its log names none of the failed jobs" };
}

// The rerun command for the failed jobs: `{jobs}` becomes `--job <name>` per job (names single-quoted for zsh -c).
const quote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
const rerunArgv = (template, jobs) => String(template).replace("{jobs}", jobs.map((j) => `--job ${quote(j)}`).join(" "));

// The park question: `base`, then what failed, the rerun, the logs and the recommendation. d = {command, rc, log,
// failed: {jobs}|{tail}, rerun: {state: "still_red", log} | {state: "none", why}}; rec = {option, why, confidence}.
function question(base, d, rec) {
  const parts = [clip(base, BASE_MAX)];
  if (d.command) parts.push(`command: ${clip(d.command, COMMAND_MAX)} (rc ${d.rc === undefined || d.rc === null ? "none" : d.rc})`);
  const f = d.failed || {};
  const logs = [d.log, d.rerun && d.rerun.log].filter(Boolean);
  const rerun = !d.rerun ? null : d.rerun.state === "still_red" ? `rerun: still red alone (${d.rerun.log})` : `rerun: no rerun: ${d.rerun.why}`;
  const tailParts = [rerun, logs.length ? `logs: ${logs.join(", ")}` : null,
    rec ? `I recommend ${rec.option} (${rec.confidence}): ${clip(rec.why, WHY_MAX)}` : null].filter(Boolean);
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
    // the end of the output is where the error is: whole lines go from the front, then the front of the last one
    const head = "last lines: ";
    const max = room + "failing: ".length - head.length;
    let from = 0;
    while (from < f.tail.length - 1 && f.tail.slice(from).join(" | ").length > max) from += 1;
    const text = f.tail.slice(from).join(" | ");
    what = head + (text.length > max ? `…${text.slice(-Math.max(1, max - 1))}` : text);
  }
  const out = [...parts, ...(what ? [what] : []), ...tailParts].join(" — ");
  return out.length > QUESTION_MAX ? `${out.slice(0, QUESTION_MAX - 1)}…` : out;
}

module.exports = { QUESTION_MAX, summaryJobs, failing, rerunRan, rerunArgv, question };
