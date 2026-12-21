"use strict";
// `engine status` shows each spec's spent and cap (S2 Task 12). In-process CLI, scratch TC_ENGINE_DIR/TC_STATE and git repo.
process.env.TC_DESK = "0";
for (const k of ["TMUX", "TMUX_PANE", "TMUX_DASH_TMUX_ARGS", "AGENT_BOARD_LEAD", "TC_SESSION", "TC_PROJECT"]) delete process.env[k];
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv, gitRepo } = require("./engine_helpers");
const cli = require("../lib/engine/cli");
const db = require("../lib/engine/db");
const { DEFAULT_BUDGET } = require("../lib/engine/policy");

const PROJECT = "status-budget-test";
const A = "docs/superpowers/specs/2026-01-01-a-design.md";
const B = "docs/superpowers/specs/2026-01-02-b-design.md";
const L = "docs/superpowers/specs/2026-01-03-l-design.md";

function arrange(t, engineJson) {
  const env = tmpEnv();
  const repo = gitRepo();
  if (engineJson) {
    fs.mkdirSync(path.join(repo.dir, "docs/superpowers"), { recursive: true });
    fs.writeFileSync(path.join(repo.dir, "docs/superpowers/engine.json"), JSON.stringify(engineJson));
  }
  const d = db.open(PROJECT);
  t.after(() => { d.close(); env.restore(); repo.cleanup(); });
  let n = 0;
  const add = (id, runner) => d.prepare("INSERT INTO specs(id, position, runner, integration, push, batch, state, created_at, updated_at) VALUES(?,?,?,?,0,'b1','queued',1000,1000)").run(id, ++n, runner, "keep");
  const status = async (...args) => {
    const out = [];
    const rc = await cli.main(["status", ...args, "--project", PROJECT], { out: (s) => out.push(s), err: () => {}, cwd: repo.dir });
    assert.equal(rc, 0);
    return out;
  };
  return { d, add, status, line: async (id) => (await status()).find((l) => l.startsWith(`${id}  `)) };
}

test("every spec line shows spent and cap", async (t) => {
  const h = arrange(t);
  h.add(A, "engine"); h.add(B, "engine"); h.add(L, "lead");
  h.d.prepare("UPDATE specs SET state='running', budget_attempts=60, budget_tokens=5000000, spent_attempts=3, spent_tokens=120000 WHERE id=?").run(A);
  h.d.prepare("UPDATE specs SET state='done', outcome='kept x', budget_attempts=60, budget_tokens=5000000, spent_attempts=7, spent_tokens=900 WHERE id=?").run(B);
  const { attempts, tokens } = DEFAULT_BUDGET;
  assert.equal(await h.line(A), `${A}  running  -  keep  attempts 3/60 · tokens 120000/5000000`);
  assert.equal(await h.line(B), `${B}  done  kept x  keep  attempts 7/60 · tokens 900/5000000`);
  assert.ok((await h.line(L)).endsWith(`  keep  attempts 0/${attempts} · tokens 0/${tokens}`), await h.line(L));
});

test("a spec row without its own cap shows the configured default", async (t) => {
  const h = arrange(t, { budget: { attempts: 80 } });
  h.add(A, "engine");
  h.d.prepare("UPDATE specs SET budget_attempts=NULL, budget_tokens=NULL WHERE id=?").run(A);
  const want = `attempts 0/80 · tokens 0/${DEFAULT_BUDGET.tokens}`;
  assert.ok((await h.line(A)).endsWith(want), await h.line(A));
  const detail = (await h.status(A)).join("\n");
  assert.ok(detail.includes(want), detail);
  assert.ok(!detail.includes("/-"), detail);
  const h2 = arrange(t);
  h2.add(B, "engine");
  h2.d.prepare("UPDATE specs SET budget_attempts=NULL, budget_tokens=NULL WHERE id=?").run(B);
  assert.ok((await h2.line(B)).endsWith(`attempts 0/${DEFAULT_BUDGET.attempts} · tokens 0/${DEFAULT_BUDGET.tokens}`));
});

test("an extended cap shows", async (t) => {
  const h = arrange(t);
  h.add(A, "engine");
  h.d.prepare("UPDATE specs SET budget_attempts=90, spent_attempts=61 WHERE id=?").run(A);
  assert.match(await h.line(A), /attempts 61\/90 · /);
});
