"use strict";
// `tmux-ctl engine keepalive install|status|uninstall` and `engine start --keepalive` (S1 part b, Task 2). Every test runs
// with HOME in a temp dir and AS_LAUNCHCTL a recording stub: nothing here reads or writes the real ~/Library/LaunchAgents.
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "TC_PROJECT"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const cp = require("node:child_process");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const db = require("../lib/engine/db");
const launchd = require("../lib/engine/launchd");

const ENGINE = path.resolve(__dirname, "../bin/engine.js");
const LABEL = "com.user.agent-board-engine.proj";

function setup(t) {
  const env = tmpEnv();
  const repo = gitRepo();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ka-home-"));
  const log = path.join(home, "launchctl.log");
  const loaded = path.join(home, "loaded");
  const stub = path.join(home, "launchctl-stub");
  fs.writeFileSync(stub, `#!/bin/sh\necho "$@" >> "${log}"\nif [ "$1" = print ]; then [ -e "${loaded}" ] && exit 0; exit 113; fi\nexit 0\n`, { mode: 0o755 });
  const e = { ...process.env, HOME: home, AS_LAUNCHCTL: stub, TC_PROJECT: "proj", TC_ENGINE_DIR: env.engineDir, TC_STATE: env.state, TC_DESK: "0", NODE_NO_WARNINGS: "1" };
  delete e.AS_PLUTIL;
  const run = (args, extra = {}) => {
    const r = cp.spawnSync(process.execPath, [ENGINE, ...args], { cwd: repo.dir, env: { ...e, ...extra }, encoding: "utf8" });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  t.after(() => { env.restore(); fs.rmSync(home, { recursive: true, force: true }); });
  const file = path.join(home, "Library", "LaunchAgents", `${LABEL}.plist`);
  const lines = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean) : []);
  return { env, repo, home, run, file, loaded, lines, e };
}
const mac = process.platform === "darwin";

test("plist content", { skip: !mac && "macOS only" }, (t) => {
  const s = setup(t);
  const r = s.run(["keepalive", "install"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out.trim().split("\n").pop(), `installed ${s.file}`);
  const saved = process.env.HOME;
  process.env.HOME = s.home;
  try {
    const p = launchd.readPlist(s.file);
    assert.equal(p.Label, LABEL);
    assert.deepEqual(p.ProgramArguments.slice(1), ["engine", "start", "--session", "proj", "--keepalive"]);
    assert.equal(p.StartInterval, 60);
    assert.equal(p.RunAtLoad, true);
    assert.equal(fs.realpathSync(p.WorkingDirectory), fs.realpathSync(s.repo.dir));
    assert.ok(p.EnvironmentVariables.PATH);
  } finally { process.env.HOME = saved; }
});

test("install bootstraps, and --session overrides the project name", { skip: !mac && "macOS only" }, (t) => {
  const s = setup(t);
  assert.equal(s.run(["keepalive", "install", "--session", "other"]).code, 0);
  const uid = process.getuid();
  assert.deepEqual(s.lines(), [`bootout gui/${uid}/${LABEL}`, `bootstrap gui/${uid} ${s.file}`]);
  assert.match(fs.readFileSync(s.file, "utf8"), /<string>other<\/string>/);
  // a second install backs the old plist up
  const r = s.run(["keepalive", "install"]);
  assert.match(r.out, /backed up the old plist to .*\.bak-\d{8}/);
});

test("status loaded and not loaded", { skip: !mac && "macOS only" }, (t) => {
  const s = setup(t);
  assert.equal(s.run(["keepalive", "status"]).out.trim(), "not loaded");
  fs.writeFileSync(s.loaded, "");
  assert.equal(s.run(["keepalive", "status"]).out.trim(), "loaded");
});

test("uninstall removes", { skip: !mac && "macOS only" }, (t) => {
  const s = setup(t);
  s.run(["keepalive", "install"]);
  const r = s.run(["keepalive", "uninstall"]);
  assert.equal(r.out.trim(), `removed ${s.file}`);
  assert.equal(fs.existsSync(s.file), false);
  assert.ok(s.lines().filter((l) => l.startsWith("bootout")).length >= 2);
  assert.equal(s.run(["keepalive", "uninstall"]).out.trim(), "not installed");
});

test("keepalive needs a verb", (t) => {
  const s = setup(t);
  assert.equal(s.run(["keepalive"]).code, 2);
  assert.equal(s.run(["keepalive", "bogus"]).code, 2);
});

function seed(s, rows) {
  const d = db.open("proj");
  try { for (const [kind, ts, extra] of rows) db.event(d, { kind, ts, ...(extra || {}) }); } finally { d.close(); }
}
const LINE = "engine: start: stopped by the user: the keep-alive leaves it\n";

test("keepalive start after a user stop starts nothing", (t) => {
  const s = setup(t);
  seed(s, [["engine_started", 100], ["engine_stopped", 200, { by: "user", text: "by the user" }]]);
  const r = s.run(["start", "--preflight", "--keepalive"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.err, LINE);
  // without --keepalive the preflight is as before
  const q = s.run(["start", "--preflight"]);
  assert.equal(q.code, 0);
  assert.equal(q.err, "");
});

test("keepalive start with no stop, or a start after the stop", (t) => {
  const s = setup(t);
  seed(s, [["engine_started", 100]]);
  assert.deepEqual(s.run(["start", "--preflight", "--keepalive"]), { code: 0, out: "", err: "" });
  seed(s, [["engine_stopped", 200, { by: "user" }], ["engine_started", 300]]);
  assert.deepEqual(s.run(["start", "--preflight", "--keepalive"]), { code: 0, out: "", err: "" });
});
