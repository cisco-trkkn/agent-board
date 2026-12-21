"use strict";
// `engine status <spec>` counts self-applies and skipped reviews (S2 Task 13).
process.env.TC_DESK = "0";
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "AGENT_BOARD_LEAD", "TC_SESSION", "TC_PROJECT"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const cli = require("../lib/engine/cli");
const db = require("../lib/engine/db");

const PROJECT = "status-counts-test";
const A = "docs/superpowers/specs/2026-01-01-a-design.md";
const B = "docs/superpowers/specs/2026-01-02-b-design.md";
const C = "docs/superpowers/specs/2026-01-03-c-design.md";

function arrange(t) {
  const env = tmpEnv();
  const repo = gitRepo();
  const d = db.open(PROJECT);
  t.after(() => { d.close(); env.restore(); repo.cleanup(); });
  let n = 0;
  for (const id of [A, B, C]) d.prepare("INSERT INTO specs(id, position, runner, integration, push, batch, state, created_at, updated_at) VALUES(?,?,?,?,0,'b1','queued',1000,1000)").run(id, ++n, "engine", "keep");
  const ev = (spec, kind, k) => { for (let i = 0; i < k; i++) d.prepare("INSERT INTO events(ts, spec, job, kind, detail) VALUES(1000, ?, NULL, ?, '{}')").run(spec, kind); };
  const status = async (...args) => {
    const out = [];
    const rc = await cli.main(["status", ...args, "--project", PROJECT], { out: (s) => out.push(s), err: () => {}, cwd: repo.dir });
    assert.equal(rc, 0);
    return out;
  };
  return { ev, status };
}

const LINE = (a, b, c) => `  self-applied ${a} · self-apply failed ${b} · reviews skipped ${c}`;

test("the counts line shows zeros for a spec with none", async (t) => {
  const h = arrange(t);
  const out = await h.status(C);
  const i = out.findIndex((l) => l.trim().startsWith("attempts "));
  assert.ok(i >= 0);
  assert.equal(out[i + 1], LINE(0, 0, 0));
});

test("the counts are the spec's own", async (t) => {
  const h = arrange(t);
  h.ev(A, "self_applied", 2); h.ev(A, "self_apply_failed", 1); h.ev(A, "review_skipped", 3);
  h.ev(B, "self_applied", 5); h.ev(B, "self_apply_failed", 4); h.ev(B, "review_skipped", 1);
  assert.ok((await h.status(A)).includes(LINE(2, 1, 3)));
  assert.ok((await h.status(B)).includes(LINE(5, 4, 1)));
});

test("the list view has no counts", async (t) => {
  const h = arrange(t);
  h.ev(A, "self_applied", 2);
  assert.ok(!(await h.status()).some((l) => l.includes("self-applied")));
});
