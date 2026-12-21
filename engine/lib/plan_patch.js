"use strict";
// What a plan says about self-apply and review skip (S2 D1, D2, C3, C7), read by the engine and by `registry validate`.
// - A mechanical task may carry a patch: in its `### Task N` section of the plan .md, a line `**Patch:**`, then a
//   fenced block opened by ```diff (three or more backticks) and closed by a line of the same backticks.
// - A task's json:metadata may carry "review": "skip".
const cp = require("node:child_process");
const os = require("node:os");

const HEADING = /^### Task (\d+)\b/;
const TEST_FILE = /(^|\/)tests?\/|\.test\.|_test\.|(^|\/)test_/;
const SUBJECT = /^(feat|fix|docs|test|chore|refactor|perf|build|ci|style)(\([^)\n]+\))?: \S.*$/;

// The lines of the plan's `### Task n` section: from its heading to the next task heading or the end.
function section(planText, n) {
  const lines = String(planText === undefined || planText === null ? "" : planText).split(/\r?\n/);
  let from = -1;
  let to = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const m = HEADING.exec(lines[i]);
    if (!m) continue;
    if (from === -1) { if (Number(m[1]) === Number(n)) from = i; } else { to = i; break; }
  }
  return from === -1 ? [] : lines.slice(from, to);
}

// The task's patch text (ending with a newline), or null: no `**Patch:**` line, no diff fence after it, or no closing fence.
function patchOf(planText, n) {
  const lines = section(planText, n);
  let i = lines.findIndex((l) => l.trim() === "**Patch:**");
  if (i === -1) return null;
  i += 1;
  while (i < lines.length && lines[i].trim() === "") i += 1;
  const open = /^(`{3,})diff[ \t]*$/.exec(lines[i] || "");
  if (!open) return null;
  const end = lines.indexOf(open[1], i + 1);
  if (end === -1) return null;
  return lines.slice(i + 1, end).join("\n") + "\n";
}

// The commit subject the plan gives the task: the first `git commit … -m "<subject>"` of its section, else the first
// backticked conventional subject, else `chore: task <n>`.
function commitSubject(planText, n) {
  const lines = section(planText, n);
  for (const l of lines) {
    const m = /git commit\b.*?-m\s+(?:"([^"]+)"|'([^']+)')/.exec(l);
    const s = m && (m[1] || m[2]);
    if (s && SUBJECT.test(s)) return s;
  }
  for (const l of lines) {
    for (const m of l.matchAll(/`([^`]+)`/g)) if (SUBJECT.test(m[1])) return m[1];
  }
  return `chore: task ${n}`;
}

// The paths a patch touches, as git itself parses it: {paths} or {error} (the first line git printed).
// `git apply --numstat` names one path per file, the new one of a rename or a copy; the same patch read in reverse
// (-R) names the old one. Both are the patch's paths: a rename removes its old path.
function patchPaths(patch) {
  const paths = [];
  for (const flags of [[], ["-R"]]) {
    // cwd: outside any repo, since `git apply` inside a subdirectory drops the paths outside it (silently, exit 0).
    const r = cp.spawnSync("git", ["apply", ...flags, "--numstat", "-z", "-"], { input: String(patch), encoding: "utf8", timeout: 20000, cwd: os.tmpdir() });
    if (r.error || r.status !== 0) {
      return { error: String((r.stderr || (r.error && r.error.message) || "git apply failed")).split("\n")[0].trim() };
    }
    for (const rec of r.stdout.split("\0").filter(Boolean)) {
      const p = rec.split("\t").slice(2).join("\t");
      if (!paths.includes(p)) paths.push(p);
    }
  }
  return paths.length ? { paths } : { error: "no file in the patch" };
}

// Documentation (D1): anything under docs/, and any *.md outside claude/.
const isDoc = (p) => p.startsWith("docs/") || (p.endsWith(".md") && !p.startsWith("claude/"));
// A declared test file (C7): a path of the task's `files` that matches TEST_FILE.
const isDeclaredTest = (files, p) => (files || []).includes(p) && TEST_FILE.test(p);
// The changed paths that force a review of a `review: skip` task: neither a declared test file nor documentation.
const forcing = (files, changed) => changed.filter((p) => !isDeclaredTest(files, p) && !isDoc(p));
// Whether a task's review may be skipped: it carries the flag, its diff is known, and nothing in it forces a review.
function skipAllowed(task, changed) {
  return !!task && task.review === "skip" && Array.isArray(changed) && forcing(task.files, changed).length === 0;
}
// The `files` of a task that make `review: skip` a planning mistake (C3): non-test, non-doc paths.
const unskippable = (files) => (files || []).filter((p) => !TEST_FILE.test(p) && !isDoc(p));

module.exports = { section, patchOf, commitSubject, patchPaths, isDoc, forcing, skipAllowed, unskippable, TEST_FILE };
