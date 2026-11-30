"use strict";
const fs = require("node:fs");
const path = require("node:path");

// Scripted backend for tests. script["<kind><task>"] = steps:
//   {status, tool?, at}  {report: text, at}  {gone: true, at}  {hang: true, at}  {tokens: N|null} (the job's usage)
//   {trust_dialog: true, at} (the pane shows Claude Code's folder-trust dialog)
//   {trust_lines: [text]} (what the launch printed about the folder's trust: the handle's `trust`)
// `at` is seconds after start; poll() returns events due by opts.now().
function createBackend(opts = {}) {
  const script = opts.script || {};
  const now = opts.now || (() => Date.now() / 1000);
  const reportDir = opts.reportDir || ".";
  const calls = [];
  const jobs = new Map(); // job id -> {reportPath, tokens}
  const pending = []; // {due, order, make}
  let n = 0;
  let order = 0;

  const queue = (due, make) => pending.push({ due, order: order++, make });
  const reportPath = (job) => job.report || path.join(reportDir, `${job.id}.md`);

  function handleFor(job, window) {
    n += 1;
    return { job: job.id, window: window || job.window || job.id, pane: `%fake${n}`, session_id: `fake-sess-${n}` };
  }

  async function start(job) {
    const handle = handleFor(job);
    calls.push({ method: "start", job, handle });
    const rp = reportPath(job);
    const t0 = now();
    queue(t0, () => ({ handle, type: "started" }));
    const steps = script[`${job.kind}${job.task == null ? "" : job.task}`] || [];
    const said = steps.find((s) => s.trust_lines);
    if (said) handle.trust = said.trust_lines;
    const tk = steps.find((s) => Object.prototype.hasOwnProperty.call(s, "tokens"));
    jobs.set(job.id, { reportPath: rp, tokens: tk ? tk.tokens : 0 }); // a job without a tokens step used none
    for (const s of steps) {
      const due = t0 + (s.at || 0);
      if (s.report !== undefined) {
        queue(due, () => {
          fs.mkdirSync(path.dirname(rp), { recursive: true });
          fs.writeFileSync(rp, s.report);
          return { handle, type: "report", path: rp };
        });
      } else if (s.gone) {
        queue(due, () => ({ handle, type: "gone" }));
      } else if (s.trust_dialog) {
        queue(due, () => ({ handle, type: "status", state: "trust_dialog", updatedAt: due, tool: null, lastToolAt: null, turnStartedAt: null }));
      } else if (s.hang) {
        queue(due, () => ({ handle, type: "status", state: "busy", updatedAt: due, tool: null, lastToolAt: null, turnStartedAt: t0 }));
      } else if (s.status) {
        queue(due, () => ({
          handle, type: "status", state: s.status, updatedAt: due,
          tool: s.tool === undefined ? null : s.tool, lastToolAt: s.tool ? due : null, turnStartedAt: t0,
        }));
      }
    }
    return handle;
  }

  async function close(handle) {
    calls.push({ method: "close", handle });
    queue(now(), () => ({ handle, type: "gone" }));
  }

  // The stuck pane of a job that failed at the trust dialog: only recorded.
  async function kill(handle) {
    calls.push({ method: "kill", handle });
  }

  async function resume(handle, text, job) {
    calls.push({ method: "resume", handle, text, job });
    if (script.resume_fails) throw new Error("cannot resume");
    return handleFor({ id: handle.job }, handle.window);
  }

  function poll() {
    const t = now();
    const due = pending.filter((p) => p.due <= t).sort((a, b) => a.due - b.due || a.order - b.order);
    for (const p of due) pending.splice(pending.indexOf(p), 1);
    return due.map((p) => p.make());
  }

  // usage(handle, {since}) -> {tokens: <int>} | {tokens: null, reason}: the job's scripted `{tokens: N|null}` step.
  function usage(handle) {
    const j = jobs.get(handle && handle.job);
    if (!j) return { tokens: 0 }; // a resumed job plays no script: it used none
    return j.tokens === null ? { tokens: null, reason: "scripted as unmeasurable" } : { tokens: j.tokens };
  }

  return { start, close, kill, resume, poll, usage, calls };
}

module.exports = { createBackend };
