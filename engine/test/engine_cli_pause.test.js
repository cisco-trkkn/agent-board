"use strict";
// engine-desk-controls Parts 3 and 5: `engine pause` / `engine unpause` write one inbox row each; `engine status` opens
// with the active pauses and thresholds. cli.main in-process, a scratch TC_ENGINE_DIR and TC_STATE; no engine runs.
process.env.TZ = "America/New_York";
const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const { tmpEnv } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const cli = require("../lib/engine/cli");
const pause = require("../lib/engine/pause");

const P = "cli-pause-test";
function mk(t) {
  const env = tmpEnv();
  dbm.open(P).close();
  t.after(() => env.restore());
  const run = async (args) => {
    const out = []; const err = [];
    const code = await cli.main([...args, "--project", P], { out: (s) => out.push(s), err: (s) => err.push(s), cwd: os.tmpdir() });
    return { code, out: out.join("\n"), err: err.join("") };
  };
  const rows = () => { const d = dbm.open(P); try { return d.prepare("SELECT kind, payload FROM inbox ORDER BY id").all().map((r) => ({ kind: r.kind, payload: JSON.parse(r.payload) })); } finally { d.close(); } };
  return { env, run, rows };
}

test("pause and unpause write one inbox row each", async (t) => {
  const h = mk(t);
  const t0 = Date.now() / 1000;
  for (const a of [["pause"], ["pause", "--for", "2h"], ["pause", "--until", "07:00"], ["pause", "--at", "65", "--window", "5h"], ["pause", "--at", "off"], ["unpause"]]) {
    const r = await h.run(a);
    assert.equal(r.code, 0, `${a.join(" ")}: ${r.err}`);
    assert.match(r.out, /no engine is running: it applies at the next tmux-ctl engine start/);
  }
  const got = h.rows();
  assert.deepEqual(got.map((r) => r.kind), ["pause", "pause", "pause", "threshold", "threshold", "resume"]);
  assert.deepEqual(got[0].payload, {});
  assert.ok(Math.abs(got[1].payload.until - (t0 + 7200)) < 5);
  assert.ok(Math.abs(got[2].payload.until - pause.parseWhen("07:00", t0)) < 5);
  assert.deepEqual([got[3].payload, got[4].payload, got[5].payload], [{ at: 65, window: "5h" }, { at: "off", window: "weekly" }, {}]);
});

// mutation: drop the range check on --at -> `--at 101` exits 0 and this fails
test("bad pause flags exit 2 and write nothing", async (t) => {
  const h = mk(t);
  for (const a of [["pause", "--at", "0"], ["pause", "--at", "101"], ["pause", "--for", "2d"], ["pause", "--until", "25:00"],
    ["pause", "--for", "2h", "--until", "07:00"], ["pause", "--window", "5h"], ["pause", "now"], ["unpause", "now"]]) {
    assert.equal((await h.run(a)).code, 2, a.join(" "));
  }
  assert.deepEqual(h.rows(), []);
});

test("status opens with the pauses and thresholds; nothing paused leaves it as it was", async (t) => {
  const h = mk(t);
  assert.equal((await h.run(["status"])).out, "no specs");
  const d = dbm.open(P);
  try {
    d.prepare("INSERT INTO desk_state (key, value, updated_at) VALUES ('paused', '1', 0), ('threshold:weekly', '65', 0)").run();
  } finally { d.close(); }
  assert.equal((await h.run(["status"])).out, "paused: by you\nthresholds: weekly 65%\nno specs");
  pause.writeFile(P, JSON.stringify({ paused: false, reason: null, until: null, stopped_by_user: true }), 0);
  assert.match((await h.run(["status"])).out, /^stopped: by the user\npaused: by you\n/);
});
