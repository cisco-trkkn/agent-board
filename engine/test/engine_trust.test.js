"use strict";
// Engine worker folder trust (spec 2026-11-25-engine-worker-trust D3, D4, D6; acceptance A3, A5).
// Isolation: tmpEnv gives a scratch TC_ENGINE_DIR, TC_STATE and TC_CLAUDE_JSON; tmux and tmux-ctl are stub scripts that
// log their argv, so no test reaches a tmux server or the real ~/.claude.json. git runs for real, on scratch repos.
process.env.TC_DESK = "0";
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const core = require("../lib/engine/core");
const fake = require("../lib/engine/backend/fake");
const claudeTmux = require("../lib/engine/backend/claude_tmux");
const inbox = require("../lib/engine/inbox");
const policy = require("../lib/engine/policy");
const rebuild = require("../lib/engine/rebuild");
const trust = require("../lib/engine/trust");

const FIX = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");
const DIALOG = FIX("trust-dialog.txt");
const DIALOG_HOOKS = FIX("trust-dialog-hooks.txt");
// The capture as a pane `n` columns wide shows it: Claude Code draws the dialog for the pane's width, breaking its lines
// between words, and each row ends in a hard newline.
const wrapAt = (text, n) => text.split("\n").map((line) => {
  const rows = [];
  let row = "";
  for (const word of line.split(" ")) {
    if (row !== "" && `${row} ${word}`.length > n) { rows.push(row); row = ` ${word}`; } else row = row === "" && !rows.length ? word : `${row} ${word}`;
  }
  return [...rows, row].join("\n");
}).join("\n");

test("the isolation seam: scratch engine dir, state and trust file; no tmux variables", (t) => {
  const env = tmpEnv(); t.after(() => env.restore());
  for (const k of ["TC_ENGINE_DIR", "TC_STATE", "TC_CLAUDE_JSON"]) assert.ok(String(process.env[k]).startsWith(env.root), k);
  for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS"]) assert.equal(process.env[k], undefined, k);
});

// ---- trust.js ----------------------------------------------------------------------------------------------------

test("shows: both real captures show the dialog, another screen does not", () => {
  assert.equal(trust.shows(DIALOG), true);
  assert.equal(trust.shows(DIALOG_HOOKS), true);
  assert.equal(trust.shows("❯ \n  ? for shortcuts\n"), false);
  assert.equal(trust.shows(""), false);
});

// Review of Task 4, minor 1: a brief or a document on the screen can quote the question; the dialog also has its option row.
// Mutation: match the question alone -> the quoting pane is reported as the dialog.
test("shows: a pane that quotes the question without the option row is not the dialog", () => {
  assert.equal(trust.OPTION_LINE, "Yes, I trust this folder");
  const quote = `> D4 detection line: \`${trust.DIALOG_LINE}\`. It must match every captured fixture.\n`;
  assert.equal(trust.shows(quote), false);
  assert.equal(trust.shows(`${trust.OPTION_LINE}\n${quote}`), false, "the option row comes after the question");
  assert.equal(trust.shows(`${quote}\n ❯ No, exit\n   ${trust.OPTION_LINE}\n`), true);
});

// Mutation: a plain `text.includes(DIALOG_LINE)` -> the question, cut at column 60, is not found.
test("shows: the question wrapped at 60 columns still matches", () => {
  for (const text of [DIALOG, DIALOG_HOOKS]) {
    const narrow = wrapAt(text, 60);
    assert.equal(narrow.includes(trust.DIALOG_LINE), false, "the fixture must wrap inside the question");
    assert.equal(trust.shows(narrow), true);
  }
});

test("rootOf: a worktree resolves to its main checkout, a plain folder to itself (real git)", (t) => {
  const repo = gitRepo(); t.after(() => repo.cleanup());
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "etrust-")); t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const wt = path.join(base, "wt");
  repo.git("worktree", "add", "-q", wt, "-b", "wtb");
  const main = fs.realpathSync(repo.dir);
  assert.equal(trust.rootOf(repo.dir), main);
  assert.equal(trust.rootOf(wt), main);
  const sub = path.join(repo.dir, "a", "b");
  fs.mkdirSync(sub, { recursive: true });
  assert.equal(trust.rootOf(sub), main);
  const plain = path.join(base, "plain");
  fs.mkdirSync(plain);
  assert.equal(trust.rootOf(plain), fs.realpathSync(plain)); // os.tmpdir() is a symlink on macOS: resolved
});

test("rootOf: an inherited GIT_DIR does not answer for the folder", (t) => {
  const repo = gitRepo(); t.after(() => repo.cleanup());
  const other = gitRepo(); t.after(() => other.cleanup());
  const old = process.env.GIT_DIR;
  process.env.GIT_DIR = path.join(other.dir, ".git");
  try { assert.equal(trust.rootOf(repo.dir), fs.realpathSync(repo.dir)); } finally {
    if (old === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = old;
  }
});

// Review of Task 4, minor 5: tools/lib/trust.py refuses when git cannot tell; the engine names the folder and says why.
// Mutation: fall back to the folder on any git failure -> rootOf answers the folder and the label hides the failure.
test("rootOf: a git failure other than 'not a git repository' throws; rootLabel names the folder and the reason (real git)", (t) => {
  const repo = gitRepo(); t.after(() => repo.cleanup());
  fs.writeFileSync(path.join(repo.dir, ".git", "config"), "this is not a git config\n");
  assert.throws(() => trust.rootOf(repo.dir), /bad config/);
  const label = trust.rootLabel(repo.dir);
  assert.ok(label.startsWith(`${fs.realpathSync(repo.dir)} (root unknown: fatal: bad config`), label);
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), "etrust-")); t.after(() => fs.rmSync(plain, { recursive: true, force: true }));
  assert.equal(trust.rootLabel(plain), fs.realpathSync(plain));
});

test("claude-tmux: a heartbeat-less pane that only quotes the question reports no trust_dialog", async (t) => {
  const s = stubBackend(t);
  s.screen(`❯ Read the brief.\n  The detection line is "${trust.DIALOG_LINE}"\n`);
  await s.backend.start(s.job({}));
  for (let i = 0; i < 2; i++) assert.deepEqual(trustEvents(s.backend.poll()), []);
});

test("declaredHooks: the settings files that parse and hold a top-level hooks key", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "etrust-")); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(trust.declaredHooks(root), []);
  fs.mkdirSync(path.join(root, ".claude"));
  const s = path.join(root, ".claude", "settings.json");
  const l = path.join(root, ".claude", "settings.local.json");
  fs.writeFileSync(s, JSON.stringify({ hooks: { PreToolUse: [] } }));
  fs.writeFileSync(l, JSON.stringify({ permissions: { hooks: 1 } })); // no top-level key
  assert.deepEqual(trust.declaredHooks(root), [s]);
  fs.writeFileSync(l, JSON.stringify({ hooks: {} }));
  assert.deepEqual(trust.declaredHooks(root), [s, l]);
  fs.writeFileSync(s, "{ not json");
  assert.deepEqual(trust.declaredHooks(root), [l]);
  fs.writeFileSync(l, JSON.stringify(["hooks"])); // not an object
  assert.deepEqual(trust.declaredHooks(root), []);
});

test("question: the spec's words, with the hooks list when there is one", () => {
  assert.equal(trust.question("/r", "/r/wt", []), "Claude Code asks to trust /r (folder /r/wt)");
  assert.equal(trust.question("/r", "/r/wt", ["/r/.claude/settings.json", "/r/.claude/settings.local.json"]),
    "Claude Code asks to trust /r (folder /r/wt); hooks declared in: /r/.claude/settings.json, /r/.claude/settings.local.json");
});

// ---- the fake backend --------------------------------------------------------------------------------------------

test("fake: a {trust_dialog: true, at} step is a trust_dialog status event; kill is recorded", async () => {
  let clock = 1000;
  const b = fake.createBackend({ now: () => clock, script: { implement1: [{ trust_dialog: true, at: 2 }] } });
  const h = await b.start({ id: "s:implement1:1", kind: "implement", task: 1 });
  assert.deepEqual(b.poll().map((e) => e.type), ["started"]);
  clock += 2;
  const ev = b.poll();
  assert.deepEqual(ev.map((e) => [e.type, e.state, e.updatedAt, e.handle.pane]), [["status", "trust_dialog", 1002, h.pane]]);
  await b.kill(h);
  assert.deepEqual(b.calls.filter((c) => c.method === "kill").map((c) => c.handle), [h]);
});

// ---- the claude-tmux backend, with stub tmux and tmux-ctl scripts -----------------------------------------------

// tmux: logs its argv and answers from files in `dir` (cap.txt: the pane's screen; display.txt: `display -p`).
// tmux-ctl: logs its argv. Neither reaches a tmux server.
function stubBackend(t) {
  const env = tmpEnv(); t.after(() => env.restore());
  const dir = env.root;
  const tmuxLog = path.join(dir, "tmux.log");
  const ctlLog = path.join(dir, "ctl.log");
  const tmuxBin = path.join(dir, "tmux-stub.sh");
  fs.writeFileSync(tmuxBin, `#!/bin/sh
printf '%s\\n' "$*" >> ${JSON.stringify(tmuxLog)}
case "$*" in
  "list-panes -s"*) printf 'myspec·implement1 %%1\\nmyspec·implement1-r1 %%2\\nmyspec·implement1-r1-r2 %%3\\n' ;;
  list-panes*window_name*) printf '%%1\\tmyspec·implement1\\n' ;;
  list-panes*) printf '%%1\\n%%2\\n' ;;
  capture-pane*) cat ${JSON.stringify(path.join(dir, "cap.txt"))} ;;
  display*) cat ${JSON.stringify(path.join(dir, "display.txt"))} 2>/dev/null || exit 1 ;;
esac
exit 0
`, { mode: 0o755 });
  const ctl = path.join(dir, "ctl-stub.sh");
  // says() gives what the next `agent` calls print: out.txt on stdout, err.txt on stderr
  fs.writeFileSync(ctl, `#!/bin/sh\nprintf '%s\\n' "$*" >> ${JSON.stringify(ctlLog)}\ncat ${JSON.stringify(path.join(dir, "out.txt"))} 2>/dev/null\ncat ${JSON.stringify(path.join(dir, "err.txt"))} >&2 2>/dev/null\nexit 0\n`, { mode: 0o755 });
  const statusDir = path.join(dir, "agent-status");
  fs.mkdirSync(statusDir, { recursive: true });
  const worktree = path.join(dir, "wt");
  fs.mkdirSync(worktree);
  const brief = path.join(dir, "brief.md");
  fs.writeFileSync(brief, "Goal: do it.\n");
  const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean) : []);
  return {
    dir, worktree, statusDir,
    backend: claudeTmux.createBackend({ session: "sess", tmuxCtl: ctl, statusDir, tmuxBin, resumeWaitMs: 0 }),
    job: (x) => ({ id: "myspec:implement1:1", spec: "myspec", kind: "implement", task: 1, attempt: 1, tier: "standard", model: "sonnet",
      effort: "low", brief, report: path.join(dir, "r.md"), worktree, ...x }),
    says: (out, err = "") => { fs.writeFileSync(path.join(dir, "out.txt"), out); fs.writeFileSync(path.join(dir, "err.txt"), err); },
    screen: (text) => fs.writeFileSync(path.join(dir, "cap.txt"), text),
    display: (text) => fs.writeFileSync(path.join(dir, "display.txt"), text),
    record: (o) => fs.writeFileSync(path.join(statusDir, "w.json"), JSON.stringify(o)),
    tmuxLines: () => lines(tmuxLog),
    captures: () => lines(tmuxLog).filter((l) => l.startsWith("capture-pane")).length,
    ctlLines: () => lines(ctlLog),
  };
}
const trustEvents = (ev) => ev.filter((e) => e.type === "status" && e.state === "trust_dialog");

test("claude-tmux: launch passes --trust on start and on resume", async (t) => {
  const s = stubBackend(t);
  const h = await s.backend.start(s.job({}));
  h.session_id = "sess-1";
  await s.backend.resume(h, "fix the findings", s.job({ id: "myspec:fix1:1", kind: "fix" }));
  const argv = s.ctlLines();
  assert.equal(argv.length, 2);
  assert.equal(argv[0], `agent myspec·implement1 --dir ${s.worktree} --trust --model sonnet --effort low --brief ${path.join(s.dir, "brief.md")}`);
  assert.match(argv[1], new RegExp(`^agent myspec·implement1-r1 --dir ${s.worktree} --trust --resume sess-1 --model sonnet --effort low --brief \\S+$`));
});

// D6: the user saw no dialog, so what `agent --trust` printed about the folder goes with the handle, for the job log.
test("claude-tmux: the trust lines tmux-ctl agent printed are on the handle, on start and on resume", async (t) => {
  const s = stubBackend(t);
  s.says("trusted /r\nhooks declared in: /r/.claude/settings.json, /r/.claude/settings.local.json\nstarted worker 'x' in window sess:x (worktree /r)\n");
  const h = await s.backend.start(s.job({}));
  assert.deepEqual(h.trust, ["trusted /r", "hooks declared in: /r/.claude/settings.json, /r/.claude/settings.local.json"]);
  h.session_id = "sess-1";
  s.says("started worker 'x' in window sess:x (worktree /r)\n", "could not trust /r: the file is read-only\ntmux-ctl: agent: trust failed for /r: launch goes on\n");
  const next = await s.backend.resume(h, "again");
  assert.deepEqual(next.trust, ["could not trust /r: the file is read-only", "tmux-ctl: agent: trust failed for /r: launch goes on"]);
  s.says("already trusted /r\nstarted worker 'x'\n");
  assert.deepEqual((await s.backend.resume(next, "again")).trust, ["already trusted /r"]);
});

for (const [name, text] of [["trust-dialog.txt", DIALOG], ["trust-dialog-hooks.txt", DIALOG_HOOKS], ["trust-dialog.txt at 60 columns", wrapAt(DIALOG, 60)]]) {
  test(`claude-tmux: a heartbeat-less pane showing ${name} reports trust_dialog on the first poll, once`, async (t) => {
    const s = stubBackend(t);
    s.screen(text);
    const h = await s.backend.start(s.job({}));
    const first = s.backend.poll();
    assert.deepEqual(first.map((e) => e.type), ["started", "status"]);
    const [ev] = trustEvents(first);
    assert.deepEqual([ev.handle, ev.state, ev.tool, ev.lastToolAt, ev.turnStartedAt], [h, "trust_dialog", null, null, null]);
    assert.equal(typeof ev.updatedAt, "number");
    assert.equal(s.captures(), 1, "one capture per poll for a job without a status record");
    assert.match(s.tmuxLines().find((l) => l.startsWith("capture-pane")), /^capture-pane -p -J -t %1\b/);
    for (let i = 0; i < 3; i++) assert.deepEqual(trustEvents(s.backend.poll()), [], "once per handle");
  });
}

test("claude-tmux: a heartbeat-less pane without the dialog reports no trust_dialog, with one capture per poll", async (t) => {
  const s = stubBackend(t);
  s.screen("❯ \n  ? for shortcuts\n");
  await s.backend.start(s.job({}));
  for (let i = 0; i < 3; i++) assert.deepEqual(trustEvents(s.backend.poll()), []);
  assert.equal(s.captures(), 3);
  s.screen(DIALOG); // the dialog can show a poll later
  assert.equal(trustEvents(s.backend.poll()).length, 1);
});

// Review focus 3: only a job without a status record is scanned; the 2-minute heartbeat catches a later dialog.
// Mutation: scan every live handle -> the busy handle's pane is captured and reports trust_dialog.
test("trust dialog after a heartbeat is not scanned", async (t) => {
  const s = stubBackend(t);
  s.screen(DIALOG);
  const h = await s.backend.start(s.job({}));
  s.record({ pane: h.pane, session_id: "s1", state: "busy", updatedAt: 100, tool: null });
  for (let i = 0; i < 3; i++) assert.deepEqual(trustEvents(s.backend.poll()), []);
  assert.equal(s.captures(), 0, "a handle with a status record is not captured for the trust check");
  // ready: the limit line's capture runs as before, and its text is not held against the dialog line
  s.record({ pane: h.pane, session_id: "s1", state: "ready", updatedAt: 101, tool: null });
  assert.deepEqual(trustEvents(s.backend.poll()), []);
  assert.equal(s.captures(), 1);
});

test("claude-tmux: kill ends the pane's process by its pid, then kills the pane", async (t) => {
  const s = stubBackend(t);
  const h = await s.backend.start(s.job({}));
  const child = cp.spawn("sleep", ["30"], { stdio: "ignore" }); // this test's own process stands in for the pane's
  t.after(() => { try { child.kill("SIGKILL"); } catch { /* gone */ } });
  const ended = new Promise((r) => child.on("exit", (code, sig) => r(sig)));
  s.display(`${child.pid}\tmyspec·implement1\n`);
  await s.backend.kill(h);
  assert.equal(await ended, "SIGTERM");
  const log = s.tmuxLines();
  const d = log.findIndex((l) => /^display -p -t %1 .*#\{pane_pid\}/.test(l));
  const k = log.findIndex((l) => l === "kill-pane -t %1");
  assert.ok(d >= 0 && k > d, `display then kill-pane: ${log.join(" | ")}`);
  assert.deepEqual(s.backend.poll().filter((e) => e.type === "gone"), [], "a killed handle is no longer watched");
});

// tmux reuses pane ids after a server restart: a pane under another window name is someone else's.
test("claude-tmux: kill leaves a pane under another window name alone, and a pane that is gone", async (t) => {
  const s = stubBackend(t);
  const h = await s.backend.start(s.job({}));
  const child = cp.spawn("sleep", ["30"], { stdio: "ignore" });
  t.after(() => { try { child.kill("SIGKILL"); } catch { /* gone */ } });
  s.display(`${child.pid}\tsomeone-else\n`);
  await s.backend.kill(h);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(child.exitCode, null);
  assert.equal(child.signalCode, null);
  assert.equal(s.tmuxLines().filter((l) => l.startsWith("kill-pane")).length, 0);
  fs.rmSync(path.join(s.dir, "display.txt")); // `display` now fails, as for a pane that is gone
  await s.backend.kill(h);
  assert.equal(child.signalCode, null);
  assert.equal(s.tmuxLines().filter((l) => l.startsWith("kill-pane")).length, 0);
});

// ---- the core, with the fake backend ------------------------------------------------------------------------------

const SPEC = "docs/superpowers/specs/2026-01-01-demo-design.md";
const PLAN = "docs/superpowers/plans/2026-01-01-demo.md";
const SPEC2 = "docs/superpowers/specs/2026-01-02-other-design.md";
const PLAN2 = "docs/superpowers/plans/2026-01-02-other.md";
const report = (o) => "notes\n\n```json:status\n" + JSON.stringify(o) + "\n```\n";
const DONE = report({ status: "done", commits: ["abc1234"], concerns: [] });
const PASS = report({ verdict: "pass", findings: [] });
const worker = (text, at = 2) => [{ status: "busy", at: 1 }, { report: text, at }, { status: "ready", at: at + 1 }];
const AT_DIALOG = [{ trust_dialog: true, at: 0 }];
const task = (subject) => ({ subject,
  description: `Do ${subject}.\n\n\`\`\`json:metadata\n${JSON.stringify({ verifyCommand: "true", modelTier: "standard", files: ["a.js"] })}\n\`\`\`` });

// o.trustRc: the exit code of the stub's `trust` (default 0). The stub logs every argv to ctl.log.
function mk(t, o = {}) {
  const env = tmpEnv();
  const repo = gitRepo();
  const wt = repo.dir;
  for (const [spec, plan] of [[SPEC, PLAN], [SPEC2, PLAN2]]) {
    fs.mkdirSync(path.dirname(path.join(wt, plan)), { recursive: true });
    fs.mkdirSync(path.dirname(path.join(wt, spec)), { recursive: true });
    fs.writeFileSync(path.join(wt, `${plan}.tasks.json`), JSON.stringify({ tasks: [task("T1")] }));
    fs.writeFileSync(path.join(wt, spec), "# Demo\n\n## Decisions\n\n- D1: keep it small.\n");
  }
  if (o.hooks) {
    fs.mkdirSync(path.join(wt, ".claude"), { recursive: true });
    fs.writeFileSync(path.join(wt, ".claude", "settings.json"), JSON.stringify({ hooks: { PreToolUse: [] } }));
  }
  const ctlLog = path.join(env.root, "ctl.log");
  const ctl = path.join(env.root, "tmux-ctl");
  fs.writeFileSync(ctl, `#!/bin/sh
printf '%s|%s\\n' "$*" "$TC_CLAUDE_JSON" >> ${JSON.stringify(ctlLog)}
if [ "$1" = "trust" ]; then
  if [ ${o.trustRc || 0} -ne 0 ]; then echo "could not trust $2: the file is read-only" >&2; exit ${o.trustRc || 0}; fi
  echo "trusted $2"; exit 0
fi
if [ "$1 $2" = "metrics start" ] || [ "$1 $2" = "metrics has" ]; then exit 0; fi
echo fresh
exit 0
`, { mode: 0o755 });
  const clock = { t: 1000 };
  const script = { implement1: AT_DIALOG, review1: worker(PASS), final_review: worker(PASS), ...(o.script || {}) };
  const backend = fake.createBackend({ script, now: () => clock.t });
  const finals = [];
  const eng = core.start({
    project: "demo", repo: wt, backend, now: () => clock.t, tmuxCtl: ctl,
    integrate: async () => ({ outcome: "merged" }), revert: async () => {}, finalize: async (spec, outcome) => { finals.push([spec.id, outcome]); },
    tell: () => {}, notify: () => {}, transcriptRoot: path.join(env.root, "transcripts"), sleep: async () => { clock.t += 5; },
  });
  const h = {
    env, wt, root: fs.realpathSync(wt), clock, script, backend, finals, eng, db: eng.db,
    add: (id = SPEC, plan = PLAN, extra = {}) => eng.addSpec({ id, plan, worktree: wt, branch: "spec-demo", integration: "keep", push: 0, batch: "b1", ...extra }),
    async step(n = 1) { for (let i = 0; i < n; i++) { clock.t += 5; await eng.tick(); } },
    async until(pred, max = 300) {
      for (let i = 0; i < max; i++) { if (pred()) return; clock.t += 5; await eng.tick(); }
      assert.fail(`not reached after ${max} ticks; events: ${h.events().map((e) => e.kind).filter((k) => !/^(inbox_|timer_fired$|deadline$|step_)/.test(k)).join(" ")}`);
    },
    events: (spec) => eng.db.prepare("SELECT * FROM events ORDER BY seq").all().map((e) => ({ ...e, detail: JSON.parse(e.detail) })).filter((e) => !spec || e.spec === spec),
    of: (kind, spec) => h.events(spec).filter((e) => e.kind === kind),
    spec: (id = SPEC) => eng.db.prepare("SELECT * FROM specs WHERE id=?").get(id),
    jobs: (id = SPEC) => eng.db.prepare("SELECT * FROM jobs WHERE spec=? ORDER BY rowid").all(id),
    wait: (id = SPEC) => inbox.openWaitFor(eng.db, id),
    signal: (answer, id = SPEC) => assert.equal(inbox.signal(eng.db, id, answer, undefined, clock.t).rc, 0),
    ctl: () => (fs.existsSync(ctlLog) ? fs.readFileSync(ctlLog, "utf8").split("\n").filter(Boolean) : []),
    trustCalls: () => h.ctl().filter((l) => l.startsWith("trust ")),
    kills: () => backend.calls.filter((c) => c.method === "kill"),
    parked: (id = SPEC) => h.spec(id).state === "awaiting_you",
    done: (id = SPEC) => h.spec(id).state === "done",
    // from the dispatch of the first job to the tick after it
    async toDialog(id = SPEC) { await h.until(() => h.of("dispatched", id).length === 1); await h.step(); },
  };
  t.after(() => { eng.stop(); env.restore(); repo.cleanup(); });
  return h;
}

// A3. Mutation: no trust_dialog branch in onWorker -> the job sits until heartbeat_timeout (2 minutes) and is retried.
test("a trust_dialog status fails the job within one tick and parks the spec approve|fail, with no retry", async (t) => {
  const h = mk(t);
  h.add();
  await h.until(() => h.of("dispatched").length === 1);
  const dispatchedAt = h.clock.t;
  await h.step();
  assert.equal(h.clock.t - dispatchedAt, 5, "one tick");
  const [job] = h.jobs();
  assert.equal(h.jobs().length, 1, "no retry job");
  assert.equal(job.state, "failed");
  const [failed] = h.of("job_failed");
  assert.deepEqual([failed.detail.reason, failed.detail.retry, failed.detail.exhausted, failed.detail.try], ["trust_dialog", null, false, 1]);
  assert.deepEqual([failed.detail.dir, failed.detail.root, failed.detail.hooks], [h.wt, h.root, []]);
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM timers WHERE fired_at IS NULL").get().n, 0, "no retry or deadline timer is pending");
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM timers WHERE kind='retry'").get().n, 0);
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE state IN ('backoff','pending')").get().n, 0);
  assert.deepEqual(h.of("escalated"), [], "no architect case");

  assert.equal(h.spec().state, "awaiting_you");
  const wait = h.wait();
  assert.equal(wait.question, `Claude Code asks to trust ${h.root} (folder ${h.wt})`);
  assert.equal(wait.options, "approve|fail");
  assert.equal(wait.step, `core:trust:${job.id}`);
  assert.equal(wait.kind, "trust");
  assert.deepEqual(JSON.parse(wait.recommendation), policy.SITE_RECS.trust);
  assert.deepEqual([policy.SITE_RECS.trust.option, policy.SITE_RECS.trust.confidence], ["approve", "low"]);
  const [asked] = h.of("awaiting_you");
  assert.deepEqual(asked.detail.stored, { job: job.id, dir: h.wt, root: h.root });
  assert.ok(asked.detail.text.startsWith("I recommend: approve (low): "), asked.detail.text);
  assert.ok(asked.detail.text.endsWith(`${wait.question} — answer with: tmux-ctl engine signal ${SPEC} approve|fail`), asked.detail.text);
  assert.deepEqual(h.trustCalls(), [], "nothing is trusted before the answer");
  assert.deepEqual(rebuild.check("demo"), { rc: 0, diffs: [] });
});

// D6. Mutation: drop the worker_trust emit in dispatch -> no event, and the engine log never names the hooks.
test("the trust lines of a launch are one worker_trust event of the job, whose text the engine log prints", async (t) => {
  const lines = ["trusted /r", "hooks declared in: /r/.claude/settings.json"];
  const h = mk(t, { script: { implement1: [{ trust_lines: lines }, ...worker(DONE)] } });
  h.add();
  await h.until(h.done);
  const [job] = h.jobs();
  const ev = h.of("worker_trust");
  assert.deepEqual(ev.map((e) => [e.job, e.detail.lines, e.detail.text]), [[job.id, lines, "trusted /r; hooks declared in: /r/.claude/settings.json"]]);
  assert.ok(ev[0].seq > h.of("dispatched")[0].seq);
  assert.equal(h.of("worker_trust").length, 1, "the jobs that printed nothing have no event");
  assert.deepEqual(rebuild.check("demo"), { rc: 0, diffs: [] });
});

test("a root that declares hooks: the question ends with the list", async (t) => {
  const h = mk(t, { hooks: true });
  h.add();
  await h.toDialog();
  const want = `Claude Code asks to trust ${h.root} (folder ${h.wt}); hooks declared in: ${h.root}/.claude/settings.json`;
  assert.equal(h.wait().question, want);
  assert.deepEqual(h.of("job_failed")[0].detail.hooks, [`${h.root}/.claude/settings.json`]);
});

// Mutation: the retry made like any other (try + 1, reserved dropped) -> try is 2 and spent_attempts 2.
test("approve trusts the folder, kills the stuck pane and starts one fresh attempt outside the counts", async (t) => {
  const h = mk(t);
  h.add();
  await h.toDialog();
  const [old] = h.jobs();
  const spentBefore = h.spec().spent_attempts;
  assert.equal(spentBefore, 1);
  h.script.implement1 = worker(DONE); // the folder is trusted now: the fresh worker starts
  h.signal("approve");
  await h.until(() => h.jobs().length >= 2);
  assert.deepEqual(h.trustCalls(), [`trust ${h.wt}|${process.env.TC_CLAUDE_JSON}`], "tmux-ctl trust <dir>, with the engine's env");
  assert.deepEqual(h.kills().map((c) => [c.handle.job, c.handle.pane]), [[old.id, old.pane]]);
  await h.step(2);
  const jobs = h.jobs().filter((j) => j.kind === "implement");
  assert.equal(jobs.length, 2, "exactly one fresh job");
  const fresh = jobs[1];
  assert.deepEqual([fresh.kind, fresh.task, fresh.tier, fresh.model], [old.kind, old.task, old.tier, old.model]);
  assert.equal(JSON.parse(fresh.detail).try, JSON.parse(old.detail).try);
  assert.equal(JSON.parse(fresh.detail).try, 1);
  const created = h.of("job_created").find((e) => e.job === fresh.id);
  assert.deepEqual([created.detail.trust_retry_of, created.detail.trusted], [old.id, true]);
  assert.equal(h.of("budget_reserve").filter((e) => [old.id, fresh.id].includes(e.job)).length, 1, "the fresh attempt reserves nothing");
  assert.equal(h.of("dispatched").filter((e) => e.job === fresh.id).length, 1);
  assert.equal(h.db.prepare("SELECT spent_attempts FROM specs WHERE id=?").get(SPEC).spent_attempts - h.of("budget_reserve").filter((e) => ![old.id, fresh.id].includes(e.job)).length,
    spentBefore, "spent_attempts is unchanged by the trust retry");
  assert.deepEqual(rebuild.check("demo"), { rc: 0, diffs: [] });
  await h.until(h.done);
  assert.equal(h.spec().outcome, "merged");
  assert.equal(h.jobs().filter((j) => j.kind === "implement").length, 2);
  assert.equal(h.trustCalls().length, 1);
  assert.deepEqual(rebuild.check("demo"), { rc: 0, diffs: [] });
});

test("approve when tmux-ctl trust fails: the fresh attempt still starts, and a dialog that returns parks again", async (t) => {
  const h = mk(t, { trustRc: 1 });
  h.add();
  await h.toDialog();
  h.signal("approve");
  await h.until(() => h.jobs().length === 2);
  const created = h.of("job_created").find((e) => e.job === h.jobs()[1].id);
  assert.equal(created.detail.trusted, false);
  assert.match(created.detail.trust_output, /^could not trust /);
  // the dialog shows again (the script is unchanged): a second park, and still no architect case and no retry
  await h.until(() => h.of("awaiting_you").length === 2);
  assert.equal(h.wait().step, `core:trust:${h.jobs()[1].id}`);
  assert.equal(h.jobs().length, 2);
  assert.deepEqual(h.of("escalated"), [], "a second trust_dialog is not failed_twice");
  assert.equal(h.spec().spent_attempts, 1);
  assert.deepEqual(rebuild.check("demo"), { rc: 0, diffs: [] });
});

test("fail ends the spec: failed — folder not trusted: <root>", async (t) => {
  const h = mk(t);
  h.add();
  await h.toDialog();
  h.signal("fail");
  await h.until(h.done);
  assert.equal(h.spec().outcome, `failed — folder not trusted: ${h.root}`);
  assert.deepEqual(h.finals, [[SPEC, `failed — folder not trusted: ${h.root}`]]);
  assert.equal(h.jobs().length, 1);
  assert.deepEqual(h.trustCalls(), []);
  assert.deepEqual(h.kills(), []);
  assert.deepEqual(rebuild.check("demo"), { rc: 0, diffs: [] });
});

test("deny is not an option of a trust park", async (t) => {
  const h = mk(t);
  h.add();
  await h.toDialog();
  assert.equal(h.wait().kind, "trust");
  assert.deepEqual(inbox.signal(h.db, SPEC, "deny", undefined, h.clock.t), { rc: 2, msg: `deny is not an option for ${SPEC} (approve|fail)` });
});

// Review focus 4. Mutation: start the fresh job when the answer is stored (answer_held) as well as when it is applied -> two jobs.
test("held approve starts one fresh attempt", async (t) => {
  const h = mk(t);
  h.add(SPEC, PLAN, { position: 0 });
  h.add(SPEC2, PLAN2, { position: 1 });
  await h.until(() => h.parked(SPEC));
  const [old] = h.jobs(SPEC);
  h.script.implement1 = worker(DONE, 40); // the other spec's job runs long enough to hold the turn
  await h.until(() => h.jobs(SPEC2).some((j) => j.state === "running"));
  h.signal("approve", SPEC);
  await h.step(2);
  assert.equal(h.of("answer_held", SPEC).length, 1, "the answer is stored while the other spec holds the turn");
  assert.equal(h.jobs(SPEC).length, 1);
  assert.deepEqual(h.trustCalls(), []);
  await h.until(() => h.done(SPEC2));
  await h.until(() => h.done(SPEC));
  await h.step(3);
  assert.equal(h.spec(SPEC).outcome, "merged");
  const mine = h.jobs(SPEC).filter((j) => j.kind === "implement");
  assert.equal(mine.length, 2, "one fresh job, never two");
  assert.equal(h.of("job_created", SPEC).filter((e) => e.detail.trust_retry_of === old.id).length, 1);
  assert.equal(h.trustCalls().length, 1);
  assert.equal(h.kills().length, 1);
  assert.ok(h.of("signal", SPEC)[0].seq > h.of("spec_done", SPEC2)[0].seq, "applied after the turn freed");
  assert.deepEqual(rebuild.check("demo"), { rc: 0, diffs: [] });
});

// A restarted engine recomputes the commands of the last input: the trust retry's one event keeps it from running twice.
test("a restart after the approve was applied starts no second fresh attempt", async (t) => {
  const h = mk(t);
  h.add();
  await h.toDialog();
  h.script.implement1 = worker(DONE, 400);
  h.signal("approve");
  await h.until(() => h.jobs().length === 2);
  h.eng.stop();
  const backend = fake.createBackend({ script: h.script, now: () => h.clock.t });
  const eng = core.start({ project: "demo", repo: h.wt, backend, now: () => h.clock.t, tmuxCtl: path.join(h.env.root, "tmux-ctl"),
    integrate: async () => ({ outcome: "merged" }), revert: async () => {}, finalize: async () => {}, tell: () => {}, notify: () => {},
    transcriptRoot: path.join(h.env.root, "transcripts") });
  t.after(() => eng.stop());
  await eng.resume();
  for (let i = 0; i < 3; i++) { h.clock.t += 5; await eng.tick(); }
  const n = eng.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind='job_created' AND json_extract(detail, '$.trust_retry_of') IS NOT NULL").get().n;
  assert.equal(n, 1);
  assert.equal(h.trustCalls().length, 1);
  assert.equal(backend.calls.filter((c) => c.method === "kill").length, 0);
});
