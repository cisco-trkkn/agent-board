"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

// git(repo, args) -> {rc, out}: never throws; out is stdout as utf8.
function git(repo, args) {
  const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { rc: r.status === null ? 1 : r.status, out: r.stdout || "" };
}

function existsAt(repo, ref, rel) {
  return git(repo, ["cat-file", "-e", `${ref}:${rel}`]).rc === 0;
}

// existingAt(repo, ref, paths) -> Set of the paths that exist at ref: existsAt's answer for each, from one git process.
function existingAt(repo, ref, paths) {
  if (!paths.length) return new Set();
  const r = spawnSync("git", ["-C", repo, "cat-file", "--batch-check=%(objecttype)"],
    { input: paths.map((p) => `${ref}:${p}\n`).join(""), encoding: "utf8", maxBuffer: Infinity });
  const lines = r.status === 0 ? r.stdout.split("\n") : []; // one line per path, in order; "<name> missing" when absent
  return new Set(paths.filter((_, i) => ["blob", "tree", "commit"].includes(lines[i])));
}

function show(repo, ref, rel) {
  const r = git(repo, ["show", `${ref}:${rel}`]);
  return r.rc === 0 ? r.out : null;
}

// The main checkout's root, also from inside a worktree (as board/metrics.py main_root).
function mainRoot(repo) {
  const r = git(repo, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const common = r.rc === 0 ? r.out.trim() : "";
  if (common && path.basename(common) === ".git") return path.dirname(common);
  return repo;
}

const PLANS = "docs/superpowers/plans/";
const listings = new Map(); // repo, ref and tip commit -> [{path, oid}]: a commit's tree never changes
const blobs = new Map(); // blob id -> {text, specLines}: a blob never changes

// The `**Spec:**` lines in the first 40 lines of a plan: all that findPlan matches on.
const specLinesOf = (text) => text.split("\n", 40).filter((l) => l.includes("**Spec:**"));

// The plan files of one branch: one git call per tip commit for the life of the process. A failed call is not kept.
function listPlans(repo, ref, tip) {
  const key = `${repo}\0${ref}\0${tip}`;
  if (listings.has(key)) return listings.get(key);
  const ls = git(repo, ["ls-tree", tip, PLANS]);
  if (ls.rc !== 0) return [];
  const out = [];
  for (const line of ls.out.split("\n")) {
    const m = /^\d+ blob ([0-9a-f]+)\t(.+\.md)$/.exec(line);
    if (m) out.push({ path: m[2], oid: m[1] });
  }
  listings.set(key, out);
  return out;
}

// Reads the blobs into `blobs` with one `git cat-file --batch`; a blob git does not have stays out, as a failed show did.
function readBlobs(repo, oids) {
  const r = spawnSync("git", ["-C", repo, "cat-file", "--batch"], { input: oids.join("\n") + "\n", maxBuffer: Infinity });
  const buf = r.stdout || Buffer.alloc(0);
  let i = 0;
  while (i < buf.length) {
    const nl = buf.indexOf(10, i);
    if (nl < 0) return;
    const [oid, type, len] = buf.toString("utf8", i, nl).split(" ");
    i = nl + 1;
    if (type !== "blob") continue; // "<oid> missing": no body follows
    const end = i + Number(len);
    if (end > buf.length) return; // git died part-way: the next call reads it again
    const text = buf.toString("utf8", i, end);
    blobs.set(oid, { text, specLines: specLinesOf(text) });
    i = end + 1;
  }
}

// findPlan(repo, spec) -> {path, text, ref}|null: plans in the working tree first, then every refs/heads branch; a plan
// matches when a `**Spec:**` line in its first 40 lines contains the spec without `#part-N`; a line carrying the full spec
// (with `#part-N`) wins. The working tree and the branch tips are read on every call, so a long-lived process never
// answers from an old branch; a tip's listing and a blob's text are read once per process. board/metrics.py find_plan
// reads the same way, and also looks at a `part-N` in the plan's file name, which this one does not.
function findPlan(repo, spec) {
  const core = spec.replace(/#part-\d+$/, "");
  const sources = [];
  const dir = path.join(repo, PLANS);
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith(".md")).sort(); } catch (_) { /* no plans dir */ }
  for (const n of names) {
    const text = fs.readFileSync(path.join(dir, n), "utf8");
    sources.push({ ref: "", path: PLANS + n, text, specLines: specLinesOf(text) });
  }
  const refs = git(repo, ["for-each-ref", "--format=%(refname) %(objectname)", "refs/heads"]);
  const listed = [];
  for (const line of refs.rc === 0 ? refs.out.split("\n").filter(Boolean) : []) {
    const [ref, tip] = line.split(" ");
    for (const p of listPlans(repo, ref, tip)) listed.push({ ref, ...p });
  }
  const need = [...new Set(listed.map((p) => p.oid))].filter((oid) => !blobs.has(oid));
  if (need.length) readBlobs(repo, need);
  for (const p of listed) if (blobs.has(p.oid)) sources.push({ ref: p.ref, path: p.path, ...blobs.get(p.oid) });
  const hits = [];
  for (const s of sources) {
    const line = s.specLines.find((l) => l.includes(core));
    if (line) hits.push({ ...s, exact: line.includes(spec) });
  }
  if (!hits.length) return null;
  const rank = (h) => (h.exact ? 0 : 2) + (h.ref === "" ? 0 : 1);
  hits.sort((a, b) => rank(a) - rank(b)); // stable: exact line first, then working tree first
  const h = hits[0];
  return { path: h.path, text: h.text, ref: h.ref || null };
}

const EXCLUDED = "docs/superpowers/";

// The rev arguments that exclude the target's work from head's commits, by how head reached main:
// on main's first-parent line (fast-forwarded): none; merged into main: `^M^1`, M the oldest first-parent
// commit of main that contains head; not in main (unmerged, rebased, squashed): `^main`. `main` is
// refs/heads/main, else refs/remotes/origin/main (a PR checkout on CI has no local branch); always the full
// ref, so a tag or a path named `main` cannot stand in.
function ownTarget(repo, head) {
  const main = ["refs/heads/main", "refs/remotes/origin/main"]
    .find((ref) => git(repo, ["rev-parse", "--verify", "-q", `${ref}^{commit}`]).rc === 0);
  if (!main) return []; // deliberate: with neither ref there is no target, so no exclusion
  const fp = git(repo, ["rev-list", "--first-parent", main, "--"]);
  if (fp.rc !== 0) return [];
  const chain = fp.out.split(/\s+/).filter(Boolean); // newest first
  if (chain.includes(head)) return [];
  const contains = (c) => git(repo, ["merge-base", "--is-ancestor", head, c]).rc === 0;
  if (!chain.length || !contains(chain[0])) return [`^${main}`];
  let lo = 0, hi = chain.length; // chain[lo] contains head; nothing from hi on does:
  while (hi - lo > 1) { // containment only grows along the first-parent line
    const mid = (lo + hi) >> 1;
    if (contains(chain[mid])) lo = mid; else hi = mid;
  }
  return [`^${chain[lo]}^1`];
}

// ownFiles(repo, base, head) -> string[]|null: the paths changed by the non-merge commits of base..head that
// the target did not bring in (see ownTarget), without docs/superpowers/; null when git fails.
// board/metrics.py _own_files is the same rule.
function ownFiles(repo, base, head) {
  const full = git(repo, ["rev-parse", "--verify", "-q", `${head}^{commit}`]);
  if (full.rc !== 0 || !full.out.trim()) return null;
  const log = git(repo, ["-c", "core.quotePath=false", "log", "--no-merges", "--no-renames", "--name-only", "--format=",
    `${base}..${head}`, ...ownTarget(repo, full.out.trim())]);
  if (log.rc !== 0) return null;
  return [...new Set(log.out.split("\n").filter((p) => p && !p.startsWith(EXCLUDED)))];
}

module.exports = { git, existsAt, existingAt, show, mainRoot, findPlan, ownFiles };
