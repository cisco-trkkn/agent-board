"use strict";
// What `stateFor` (core.js) gave decide, rebuilt from an engine database for every spec the engine ran:
// inputs(dbFile, {repo}) -> {specs: [{spec, ref, tasks, jobs, events, retry, retrySource}], maxSeq}.
// The database is opened read-only; the plan files are read from git in `repo`.
const cp = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const { compile } = require("../engine/compile");
const planPatch = require("../plan_patch");
const policy = require("../engine/policy");

// core.js INPUTS: the event kinds the strategy is asked about.
const INPUT_KINDS = ["spec_started", "stale_result", "job_done", "job_failed", "check_result", "architect_decision", "integrated", "signal"];

const parse = (s) => { try { return JSON.parse(s); } catch (_) { return null; } };

function git(repo, ...args) {
  const r = cp.spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 1 << 26 });
  return r.status === 0 ? r.stdout : null;
}

// The file at origin/main, else the spec's branch, else origin/<branch>, else the newest commit on any ref that has it.
function show(repo, file, branch) {
  for (const ref of ["origin/main", ...(branch ? [branch, `origin/${branch}`] : [])]) {
    const text = git(repo, "show", `${ref}:${file}`);
    if (text !== null) return { text, ref };
  }
  // the newest commit touching the file may be the one that deleted it: go back until one has it
  for (const ref of (git(repo, "log", "--all", "--format=%H", "--", file) || "").split("\n").filter(Boolean)) {
    const text = git(repo, "show", `${ref}:${file}`);
    if (text !== null) return { text, ref };
  }
  return null;
}

// The tasks as core.js plan(spec) builds them. The plan text is read at the ref that has the .tasks.json.
function planOf(repo, spec) {
  const found = show(repo, `${spec.plan}.tasks.json`, spec.branch);
  const compiled = found && compile(found.text);
  if (!compiled || compiled.error) throw new Error(`replay: no plan for spec ${spec.id} (${spec.plan})`);
  const doc = JSON.parse(found.text);
  const raw = Array.isArray(doc) ? doc : doc.tasks;
  const planText = git(repo, "show", `${found.ref}:${spec.plan}`);
  const tasks = compiled.tasks.map((t, i) => ({ ...t, patch: planText === null ? null : planPatch.patchOf(planText, t.n),
    commit: planPatch.commitSubject(planText === null ? "" : planText, t.n), description: String((raw[i] || {}).description || ""),
    gate: /"userGate"\s*:\s*true/.test(String((raw[i] || {}).description || "")) }));
  return { ref: found.ref, tasks };
}

// The retry table of the spec_started event's retry_policies rows (core.js retryRows), else the defaults.
function retryOf(events) {
  const started = events.find((e) => e.kind === "spec_started");
  const retry = {};
  for (const { table, row } of (started && started.detail.rows) || []) {
    if (table !== "retry_policies") continue;
    const { kind, backoff_s, no_retry_on, ...rest } = row;
    retry[kind] = { ...rest, backoff_s: parse(backoff_s), no_retry_on: parse(no_retry_on) };
  }
  if (Object.keys(retry).length) return { retry, retrySource: "recorded" };
  for (const k of Object.keys(policy.DEFAULT_RETRY)) retry[k] = policy.retryFor({}, k);
  return { retry, retrySource: "default" };
}

function inputs(dbFile, { repo }) {
  // checked once: without it every git call fails and reads as "no plan"
  if (git(repo, "rev-parse", "--git-dir") === null) throw new Error(`replay: not a git repository: ${repo}`);
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    const marks = INPUT_KINDS.map(() => "?").join(",");
    const rows = db.prepare("SELECT * FROM specs WHERE COALESCE(runner,'engine')!='lead' ORDER BY created_at").all();
    const specs = [];
    let maxSeq = 0;
    for (const spec of rows) {
      const events = db.prepare(`SELECT * FROM events WHERE spec=? AND kind IN (${marks}) ORDER BY seq`).all(spec.id, ...INPUT_KINDS)
        .map((e) => ({ ...e, detail: parse(e.detail) || {} }));
      if (!events.length) continue;
      const { ref, tasks } = planOf(repo, spec);
      const jobs = db.prepare("SELECT * FROM jobs WHERE spec=? ORDER BY rowid").all(spec.id);
      specs.push({ spec, ref, tasks, jobs, events, ...retryOf(events) });
      maxSeq = Math.max(maxSeq, events[events.length - 1].seq);
    }
    return { specs, maxSeq };
  } finally {
    db.close();
  }
}

module.exports = { INPUT_KINDS, inputs };
