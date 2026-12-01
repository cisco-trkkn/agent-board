"use strict";
// The leaked variables (S0): a tmux server or pane the engine starts must not inherit a Claude session's markers.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const dbm = require("../lib/engine/db");
const schedule = require("../lib/engine/schedule");
const claudeTmux = require("../lib/engine/backend/claude_tmux");
const leadTmux = require("../lib/desk/lead_tmux");

// Written out here, not imported: the test's own copy of the list is what the code is checked against.
const LEAKED = ["CLAUDECODE", "CLAUDE_CODE_X", "CLAUDE_PID", "CLAUDE_EFFORT", "AI_AGENT", "AGENT_BOARD_LEAD"];
const IS_LEAK = /^(CLAUDECODE|CLAUDE_CODE_.*|CLAUDE_PID|CLAUDE_EFFORT|AI_AGENT|AGENT_BOARD_LEAD)$/;

// A scratch dir and, for the test's length, a process.env that carries every leaked name and one name to keep.
function leaky(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cleanenv-"));
  const saved = new Map();
  const set = (k, v) => { if (!saved.has(k)) saved.set(k, process.env[k]); if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  t.after(() => {
    for (const [k, v] of saved) set(k, v);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  set("TMUX", undefined); // the runner's own tmux server has no part in these calls
  for (const k of LEAKED) set(k, "leaked");
  set("AGENT_BOARD_REPO", "r");
  return { dir, set };
}

// An executable that logs one line per call: its arguments, the leaked names in its env (names only) and a few picked
// values, never the whole env. `list-panes` prints `panes`; `has-session` fails, so a session gets created.
function recorder(dir, name, panes = "") {
  const log = path.join(dir, `${name}.log`);
  const bin = path.join(dir, name);
  fs.writeFileSync(bin, `#!${process.execPath}
const fs = require("node:fs");
const pick = Object.fromEntries(["AGENT_BOARD_REPO", "CLAUDE_CODE_FROM_OPTS", "ENGINE_JOB", "OPT_VAR", "TMUX"].map((k) => [k, process.env[k]]));
const leaks = Object.keys(process.env).filter((k) => ${IS_LEAK}.test(k)).sort();
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: process.argv.slice(2), leaks, pick }) + "\\n");
if (process.argv.includes("has-session")) process.exit(1);
if (process.argv.includes("list-panes")) process.stdout.write(${JSON.stringify(panes)});
`, { mode: 0o755 });
  return { bin, calls: () => fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) };
}

test("cleanEnv drops exactly the leaked names and leaves its input alone", () => {
  const { cleanEnv } = require("../lib/engine/env");
  const given = { CLAUDECODE: "1", CLAUDE_CODE_X: "1", CLAUDE_PID: "1", CLAUDE_EFFORT: "1", AI_AGENT: "1", AGENT_BOARD_LEAD: "1", AGENT_BOARD_REPO: "r", PATH: "p" };
  const before = { ...given };
  assert.deepEqual(cleanEnv(given), { AGENT_BOARD_REPO: "r", PATH: "p" });
  assert.deepEqual(given, before);
  const near = { CLAUDE_CONFIG_DIR: "c", CLAUDE_CODE: "c", CLAUDECODE_X: "x", MY_CLAUDE_CODE_X: "m", TC_STATE: "s", DISCORD_BOT_TOKEN: "d" };
  assert.deepEqual(cleanEnv(near), near);
});

// mutation: drop cleanEnv() from baseEnv -> every leaked name reaches tmux-ctl and tmux
test("claude-tmux: tmux-ctl agent and tmux get no leaked variable, and do get ENGINE_JOB and opts.env", async (t) => {
  const { dir } = leaky(t);
  const ctl = recorder(dir, "ctl");
  const tmux = recorder(dir, "tmux", "myspec·implement1 %1\n");
  const backend = claudeTmux.createBackend({
    session: "eng", tmuxCtl: ctl.bin, tmuxBin: tmux.bin, statusDir: dir, env: { OPT_VAR: "o", CLAUDE_CODE_FROM_OPTS: "1" },
  });
  await backend.start({ id: "myspec:implement1:1", worktree: dir, model: "sonnet", effort: "low", brief: path.join(dir, "brief.md") });
  const [agent] = ctl.calls();
  assert.equal(agent.args[0], "agent");
  assert.deepEqual(agent.leaks, ["CLAUDE_CODE_FROM_OPTS"]); // opts.env is applied after cleaning
  assert.deepEqual(agent.pick, { AGENT_BOARD_REPO: "r", CLAUDE_CODE_FROM_OPTS: "1", ENGINE_JOB: "myspec:implement1:1", OPT_VAR: "o" });
  for (const c of tmux.calls()) assert.deepEqual(c.leaks, ["CLAUDE_CODE_FROM_OPTS"], c.args[0]);
  assert.equal(process.env.CLAUDECODE, "leaked"); // the engine's own env is left alone
});

// mutation: give tmuxRun {...process.env} again -> the new server and window get every leaked name
test("a scheduled run's tmux calls get no leaked variable", (t) => {
  const { dir, set } = leaky(t);
  const tmux = recorder(dir, "tmux");
  set("PATH", `${dir}${path.delimiter}${process.env.PATH}`); // the runner calls `tmux` by name
  set("TMUX_TMPDIR", dir);
  set("TC_ENGINE_DIR", path.join(dir, "engine"));
  const db = dbm.open("demo");
  t.after(() => db.close());
  const facts = { name: "x", command: "true", cwd: dir, env: {}, window: "sched·x", rc_file: path.join(dir, "x.rc"), log: path.join(dir, "x.log") };
  db.prepare("INSERT INTO steps(key, spec, kind, state, result, created_at, updated_at) VALUES (?,?,?,?,?,?,?)")
    .run("schedule_run:x@1", null, "schedule_run", "intent", JSON.stringify(facts), 1, 1);
  assert.deepEqual(schedule.runIntents(db, { project: "demo", now: 2, tmuxArgs: ["-L", "cleanenv", "-f", "/dev/null"] }), ["schedule_run:x@1"]);
  const calls = tmux.calls();
  assert.deepEqual(calls.map((c) => c.args[4]), ["has-session", "new-session", "set-option", "new-window"]);
  for (const c of calls) {
    assert.deepEqual(c.leaks, [], c.args[4]);
    assert.deepEqual(c.pick, { AGENT_BOARD_REPO: "r", TMUX: "" }, c.args[4]);
  }
});

// mutation: give create() {...process.env} again -> every leaked name reaches tmux
test("the desk lead's tmux calls get no leaked variable", (t) => {
  const { dir, set } = leaky(t);
  const tmux = recorder(dir, "tmux");
  set("TC_TMUX_BIN", tmux.bin);
  const lead = leadTmux.create({ session: "s", tmuxArgs: ["-L", "cleanenv"], repo: dir, project: "demo" });
  assert.deepEqual(lead.occupied(), { busy: false, what: null });
  const [call] = tmux.calls();
  assert.ok(call.args.includes("list-panes"));
  assert.deepEqual(call.leaks, []);
  assert.equal(call.pick.AGENT_BOARD_REPO, "r");
});
