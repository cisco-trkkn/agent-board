"use strict";
// The live check of docs/superpowers/plans/2026-12-25-queue-report-gaps.md: run it from the checkout under test,
//   node docs/superpowers/notes/2026-12-25-queue-report-gaps-check.js
// It copies the live repository's branches, its metrics files and the engine database into a temp directory, then checks
// there: (1) the old and the new findPlan give the same plan for every spec of two batches; (2) `registry report` of the
// 19-spec batch ends in under 60 s and has the facts of every spec; (3) the queue report of the queue that held that batch
// has its registry and sleep parts; (4) `awake sleeps` takes a time with milliseconds. It only reads live data: the
// metrics, the database, the sleep log. Exit 0: all hold.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");

const OLD = "5203844a"; // the last commit with the old findPlan
const BIG = "2026-12-11-2";
const BATCHES = [BIG, "2026-12-21-2"];
const LIMIT_S = 60;

const CODE = path.resolve(__dirname, "../../..");
const out = (...a) => console.log(...a);
let bad = 0;
const check = (name, ok, more = "") => { out(`${ok ? "ok  " : "FAIL"} - ${name}${more ? `: ${more}` : ""}`); if (!ok) bad += 1; };
const sh = (cmd, args, o = {}) => cp.execFileSync(cmd, args, { encoding: "utf8", maxBuffer: Infinity, ...o });

const live = path.dirname(sh("git", ["-C", CODE, "rev-parse", "--path-format=absolute", "--git-common-dir"]).trim());
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "qrg-")));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(130));

// The copy: its own refs, index and config; the live objects are borrowed read-only (alternates). Same folder name, because
// metrics.py names the engine database after it.
const repo = path.join(tmp, path.basename(live));
const git = (...a) => sh("git", ["-C", repo, ...a]);
sh("git", ["init", "-q", "-b", "main", repo]);
fs.writeFileSync(path.join(repo, ".git/objects/info/alternates"), path.join(live, ".git/objects") + "\n");
const refs = sh("git", ["-C", live, "for-each-ref", "--format=create %(refname) %(objectname)", "refs/heads"]);
sh("git", ["-C", repo, "update-ref", "--stdin"], { input: refs });
for (const [k, v] of [["user.name", "t"], ["user.email", "t@t"], ["commit.gpgsign", "false"], ["core.hooksPath", "/dev/null"]]) git("config", k, v);
git("reset", "-q", "--hard", "main");
fs.cpSync(path.join(live, "docs/superpowers/metrics"), path.join(repo, "docs/superpowers/metrics"), { recursive: true });

const engineDir = path.join(tmp, "engine");
const state = path.join(tmp, "state");
fs.mkdirSync(engineDir); fs.mkdirSync(state);
const dbFile = path.join(engineDir, `${path.basename(live)}.sqlite`);
const liveDb = new DatabaseSync(path.join(os.homedir(), ".local/state/agent-board/engine", `${path.basename(live)}.sqlite`), { readOnly: true });
liveDb.exec(`VACUUM INTO '${dbFile.replace(/'/g, "''")}'`);
liveDb.close();
const env = { ...process.env, TC_ENGINE_DIR: engineDir, TC_STATE: state, TC_IMPROVE_TICK: "0", TMUX: process.env.TMUX || "/dev/null,0,0" };
delete env.REGISTRY_METRICS_CMD;
Object.assign(process.env, env);
const ctl = path.join(CODE, "bin/tmux-ctl");

// 1. The old module runs unchanged; only its repeated git calls are answered from memory, else it takes minutes per spec.
// A `git show <ref>:<plan>` counts as repeated when another branch has the same blob there.
const lines = fs.readFileSync(path.join(repo, "docs/superpowers/metrics/runs.jsonl"), "utf8").split("\n").filter(Boolean)
  .map((l) => { try { return JSON.parse(l); } catch (_) { return {}; } });
const specs = [...new Set(BATCHES.flatMap((b) => lines.filter((l) => l.batch === b)
  .flatMap((l) => [...(l.specs && Array.isArray(l.specs) ? l.specs : []), ...Object.keys(l.assignment || {}), ...(typeof l.spec === "string" ? [l.spec] : [])])))].sort();
const real = cp.spawnSync;
const seen = new Map();
const blobOf = new Map(); // "<ref>:<path>" -> blob id
for (const ref of git("for-each-ref", "--format=%(refname)", "refs/heads").split("\n").filter(Boolean)) {
  for (const l of git("ls-tree", ref, "docs/superpowers/plans/").split("\n").filter(Boolean)) {
    const [meta, name] = l.split("\t");
    blobOf.set(`${ref}:${name}`, meta.split(" ")[2]);
  }
}
const oldFile = path.join(tmp, "old_git.js");
fs.writeFileSync(oldFile, sh("git", ["-C", CODE, "show", `${OLD}:engine/lib/registry/git.js`]));
cp.spawnSync = (cmd, args, o) => {
  const k = (args[2] === "show" && blobOf.get(args[3])) || JSON.stringify([cmd, args]);
  if (!seen.has(k)) seen.set(k, real(cmd, args, o));
  return seen.get(k);
};
const old = require(oldFile);
cp.spawnSync = real;
const now = require(path.join(CODE, "engine/lib/registry/git.js"));
let same = 0, found = 0;
for (const s of specs) {
  const a = old.findPlan(repo, s), b = now.findPlan(repo, s);
  if (a) found += 1;
  if (JSON.stringify(a) === JSON.stringify(b)) same += 1;
  else out(`differs: ${s}: old ${a && `${a.path} ${a.ref}`}, new ${b && `${b.path} ${b.ref}`}`);
}
check(`old and new findPlan agree`, specs.length >= 20 && found > 0 && same === specs.length, `${same} of ${specs.length} specs, ${found} with a plan`);

// 2. The analysis file goes first: the report then also makes it, the longest path.
fs.rmSync(path.join(repo, `docs/superpowers/metrics/analysis/${BIG}.md`), { force: true });
const t0 = process.hrtime.bigint();
const r = cp.spawnSync(ctl, ["registry", "report", BIG], { cwd: repo, encoding: "utf8", env });
const took = Number(process.hrtime.bigint() - t0) / 1e9;
check(`registry report ${BIG} under ${LIMIT_S} s`, r.status === 0 && took < LIMIT_S, `${took.toFixed(1)} s, exit ${r.status}, load ${os.loadavg()[0].toFixed(1)}, ${(r.stderr || r.stdout).trim().split("\n")[0]}`);

// A spec whose facts fail is one `n/a: <error>` row and exit 0, so the exit code alone does not show it.
const rows = (fs.readFileSync(path.join(repo, `docs/superpowers/metrics/analysis/${BIG}.md`), "utf8").split("## Prediction against outcome")[1] || "")
  .split("\n\n").find((p) => p.startsWith("| spec |"))?.split("\n").slice(2) || [];
const noFacts = rows.filter((l) => /\| n\/a: /.test(l));
check(`registry report ${BIG} has the facts of every spec`, rows.length >= 18 && noFacts.length === 0, `${rows.length} rows, ${noFacts.length} failed${noFacts.length ? `, first: ${noFacts[0]}` : ""}`);

// 3. The database as it was just before that queue finished, and none of its report steps.
const db = require(path.join(CODE, "engine/lib/engine/db.js")).open(path.basename(live)); // the copy, through the code under test: it adds the tables and columns the live database does not have yet
const last = db.prepare("SELECT MAX(e.seq) AS s FROM events e JOIN specs s ON s.id=e.spec WHERE e.kind='spec_added' AND s.batch=?").get(BIG).s;
const fin = db.prepare("SELECT MIN(seq) AS s FROM events WHERE kind='queue_finished' AND seq>?").get(last).s;
if (fin) db.prepare("DELETE FROM events WHERE seq>=?").run(fin);
db.exec("DELETE FROM steps WHERE kind IN ('registry_report', 'commit_report', 'artifact', 'awake_off')");
// Every call that would leave the copy (a page, the keep-awake hold) is only logged.
const wrap = path.join(tmp, "tmux-ctl");
fs.writeFileSync(wrap, `#!/bin/sh\ncase "$1 $2" in\n  "metrics report"|"metrics status"|"registry report"|"awake sleeps") exec "${ctl}" "$@" ;;\nesac\necho "$@" >> "${tmp}/not-run.log"\n`, { mode: 0o755 });
const qr = require(path.join(CODE, "engine/lib/engine/queue_report.js"));
const rel = qr.write({ db, repo, project: path.basename(live), tmuxCtl: wrap, env });
const failed = db.prepare("SELECT key, result FROM steps WHERE kind='registry_report' AND state<>'done'").all();
const ran = db.prepare("SELECT key FROM steps WHERE kind='registry_report' AND state='done'").all().map((x) => x.key.split(":")[0]);
db.close();
const text = fs.readFileSync(path.join(repo, rel), "utf8");
const SECTIONS = ["Metrics", "Seen", "Sleep", "Improve"]; // in the report's order; a batch's own text has "## " headings too
const part = (name) => {
  const from = text.indexOf(`\n## ${name}\n`);
  const to = text.indexOf(`\n## ${SECTIONS[SECTIONS.indexOf(name) + 1]}\n`, from);
  return from < 0 || to < 0 ? "" : text.slice(from + name.length + 5, to).trim();
};
check("the queue report has every registry part", new RegExp(`^### Batch ${BIG}$`, "m").test(part("Metrics")) && /^Analysis: \S/m.test(part("Metrics")) && !/^Analysis: \(not available/m.test(part("Metrics")),
  `${(part("Metrics").match(/^Analysis: /gm) || []).length} analysis lines`);
check("the queue report has its sleep part", part("Sleep") !== "" && !/not available/.test(part("Sleep")) && ran.includes("awake_sleeps"), `${part("Sleep").split("\n").length} lines, first: ${part("Sleep").split("\n")[0]}`);
check("no report call failed", failed.length === 0 && ran.length >= 4, `${ran.length} calls done${failed.map((f) => `; ${f.key}: ${f.result}`).join("")}`);

// 4. The time the engine sent for that queue, against the same time without its milliseconds, on the real sleep log.
const sleeps = (t) => { const p = cp.spawnSync(ctl, ["awake", "sleeps", t], { cwd: repo, encoding: "utf8", env }); return JSON.stringify([p.status, p.stdout, p.stderr]); };
const [ms, plain, broken] = ["2026-12-11T10:03:11.815Z", "2026-12-11T10:03:11Z", "2026-12-11T10:03:11.8x5Z"].map(sleeps);
check("awake sleeps gives the same with and without milliseconds", ms === plain && JSON.parse(ms)[0] === 0);
check("awake sleeps refuses a malformed time", JSON.parse(broken)[0] === 2, JSON.parse(broken)[2].trim());
out(bad ? `FAILED: ${bad}` : "ALL PASS");
process.exitCode = bad ? 1 : 0;
