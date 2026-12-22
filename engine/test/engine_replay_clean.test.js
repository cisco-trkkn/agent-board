"use strict";
// The fixture cleaner is a privacy gate: its output goes into a public repo. Every test text here is invented.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { WORDS, KEYS, cleaner, check, skeleton } = require("../lib/replay/clean");
const old = require("../lib/engine/strategy/spec_driven");
const planPatch = require("../lib/plan_patch");
const policy = require("../lib/engine/policy");
const db = require("../lib/engine/db");
const { inputs: replayInputs } = require("../lib/replay/inputs");
const { syntheticDb } = require("./replay_helpers");

const PLAN = "docs/superpowers/plans/2026-01-01-alpha.md";
const PLAN2 = "docs/superpowers/plans/2026-01-02-beta.md";
const TRACKED = new Set([PLAN, PLAN2, "src/app.js", "test/app.test.js", "docs/a.md"]);
const make = () => cleaner({ tracked: (p) => TRACKED.has(p) });
const words = new Set(WORDS);
const TEXT = /^text#\d+$/;
// the extensions a path token may keep; any other one becomes `.x`
const EXTENSIONS = "js ts py go md json yml yaml sh zsh sql txt css html toml".split(" ");
const PTOKEN = new RegExp(`^(docs/|claude/)?(config/)?p[0-9]+(\\.test)?(\\.(${EXTENSIONS.join("|")}|x))?$`);

// one spec input with `detail` as the only event's detail
const wrap = (detail, spec = { id: PLAN, plan: PLAN }) =>
  ({ spec, tasks: [], jobs: [], events: [{ seq: 1, spec: spec.id, kind: "job_done", job: "alpha:implement1:1", detail }], retry: {} });
const cleanDetail = (detail, c = make()) => c.input(wrap(detail)).events[0].detail;

function freeze(v) {
  if (v && typeof v === "object") { Object.values(v).forEach(freeze); Object.freeze(v); }
  return v;
}

// ---- the accepted shapes -------------------------------------------------------------------------------------------

test("empty and whitespace-only strings are kept", () => {
  const out = cleanDetail({ text: "", note: "  \n\t " });
  assert.deepStrictEqual(out, { text: "", note: "  \n\t " });
});

test("a member of WORDS is kept", () => {
  assert.deepStrictEqual(cleanDetail({ status: { status: "blocked", verdict: "pass" }, reason: "usage_limit" }),
    { status: { status: "blocked", verdict: "pass" }, reason: "usage_limit" });
});

test("other text is a text token", () => {
  assert.match(cleanDetail({ text: "an invented sentence" }).text, TEXT);
});

test("a tracked path is kept and another one is a path token, in files and changed only", () => {
  const out = cleanDetail({ files: ["src/app.js", "src/invented.js"], changed: ["test/app.test.js"] });
  assert.equal(out.files[0], "src/app.js");
  assert.match(out.files[1], PTOKEN);
  assert.equal(out.changed[0], "test/app.test.js");
});

test("a kept spec id, plan path and job id stay in id fields", () => {
  const c = make();
  const out = c.input({
    spec: { id: `${PLAN}#part-2`, plan: PLAN }, tasks: [],
    jobs: [{ id: "alpha-p2:self_apply3:1", spec: `${PLAN}#part-2`, kind: "self_apply" }],
    events: [{ seq: 1, job: "alpha-p2:architect:2", spec: `${PLAN}#part-2`, detail: { architect_job: "alpha-p2:architect:2" } }],
    retry: {},
  });
  assert.equal(out.spec.id, `${PLAN}#part-2`);
  assert.equal(out.spec.plan, PLAN);
  assert.equal(out.jobs[0].id, "alpha-p2:self_apply3:1");
  assert.equal(out.jobs[0].spec, `${PLAN}#part-2`);
  assert.equal(out.events[0].job, "alpha-p2:architect:2");
  assert.equal(out.events[0].detail.architect_job, "alpha-p2:architect:2");
  assert.deepStrictEqual(check([out], { kept: c.kept() }), []);
});

test("an untracked spec id, plan and job id are text tokens", () => {
  const out = make().input(wrap({}, { id: "docs/invented.md", plan: "docs/invented.md" }));
  assert.match(out.spec.id, TEXT);
  assert.match(out.spec.plan, TEXT);
  assert.match(make().input(wrap({}, { id: "docs/invented.md" })).events[0].job, TEXT);
});

test("the step shapes are kept", () => {
  const c = make();
  for (const step of ["integrate", "ci_red:2", "core:failed_twice:alpha:implement1:1", "core:integrate", "core:blocked:3",
    "architect:verify_red:1:alpha:fix1:2", "architect:residual_findings::alpha:fix_wave:1", "architect:blocked:2:"]) {
    assert.equal(cleanDetail({ step }, c).step, step, step);
  }
});

test("a step outside the shapes is a text token", () => {
  for (const step of ["ci_red:2 and more", "ci_red:", "core:", "core:invented words", "core:blocked:", "core:step:push:alpha",
    "architect:invented:1:", "architect:blocked:one:", "architect:blocked:1", "integrate\nmore", "invented"]) {
    assert.match(cleanDetail({ step }).step, TEXT, step);
  }
});

test("numbers, booleans, null and structure are kept", () => {
  const detail = { rc: 3, ok: false, task: null, tasks: [1, [2, {}]], status: {} };
  assert.deepStrictEqual(cleanDetail(detail), detail);
});

test("a field never seen before is cleaned by the same rules", () => {
  const out = cleanDetail({ invented_field: { deeper: ["invented text", 4] } });
  const [key] = Object.keys(out);
  assert.match(key, /^key#\d+$/);
  const inner = out[key];
  assert.match(Object.keys(inner)[0], /^key#\d+$/);
  assert.match(Object.values(inner)[0][0], TEXT);
  assert.equal(Object.values(inner)[0][1], 4);
});

test("input does not change its argument", () => {
  const raw = freeze(wrap({ text: "invented", files: ["x.js"] }));
  make().input(raw);
  assert.equal(raw.events[0].detail.text, "invented");
});

test("a value that is not plain data is refused", () => {
  for (const v of [Buffer.from("invented"), new Date(0), new Map(), () => 1, 1n, Symbol("x")]) {
    assert.throws(() => cleanDetail({ text: v }), /replay clean/);
    assert.equal(check([wrap({ text: v }, { id: "" })], { kept: ["alpha:implement1:1"] }).length, 1);
  }
});

test("rows with a null prototype, as sqlite gives them, are cleaned", () => {
  const row = Object.assign(Object.create(null), { id: "invented", n: 1 });
  assert.match(cleanDetail({ rows: [row] }).rows[0].id, TEXT);
});

// ---- tokens --------------------------------------------------------------------------------------------------------

test("the same text is the same token across two specs, two texts never share one", () => {
  const c = make();
  const a = cleanDetail({ text: "one invented", note: "two invented", files: ["x.js", "y.js"] }, c);
  const b = c.input(wrap({ note: "one invented", changed: ["y.js", "x.js"] }, { id: PLAN2 })).events[0].detail;
  assert.equal(b.note, a.text);
  assert.notEqual(a.text, a.note);
  assert.notEqual(a.files[0], a.files[1]);
  assert.deepStrictEqual(b.changed, [a.files[1], a.files[0]]);
});

test("WORDS holds every literal the old code compares with", () => {
  const src = fs.readFileSync(path.join(__dirname, "../lib/engine/strategy/spec_driven.js"), "utf8");
  const literals = [...new Set([...src.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]))];
  assert.ok(literals.length > 40);
  assert.deepStrictEqual(literals.filter((w) => !words.has(w)), []);
});

test("WORDS holds the listed words", () => {
  const listed = ["skip", "still_red", "none", "high", "medium", "low", "specs", "retry_policies", "park", "fail_spec",
    "spec_started", "stale_result", "job_done", "job_failed", "check_result", "architect_decision", "integrated", "signal",
    "refresh", "implement", "fix", "fix_wave", "ci_fix", "self_apply", "review", "re_review", "final_review", "architect",
    ...old.TIERS, ...Object.values(policy.DEFAULT_RETRY).flatMap((r) => r.no_retry_on)];
  assert.deepStrictEqual(listed.filter((w) => !words.has(w)), []);
});

test("KEYS holds the engine's columns and no task number or job id", () => {
  const mem = new DatabaseSync(":memory:");
  mem.exec(db.SCHEMA);
  const keys = new Set(KEYS);
  for (const t of ["specs", "jobs", "events", "retry_policies"]) {
    for (const c of mem.prepare(`PRAGMA table_info(${t})`).all()) assert.ok(keys.has(c.name), `${t}.${c.name}`);
  }
  assert.deepStrictEqual(KEYS.filter((k) => !/^[a-z][A-Za-z_]*$/.test(k)), []);
});

const AWKWARD = [".github/workflows/test.yml", "config/a.json", "docs/b.md", "docs/config/x", "claude/worker.md",
  "claude/config/x.md", "claude/tests/x.md", "README.md", "a/tests/b.py", "test_x.py", "test_x", "tests/run", "x_test.go",
  "a.test.js", "a.test.", ".env", "a.env", "settings.local.json", "src/auth/x.js", "migrations/1.sql", "security",
  "bin/tmux-ctl", "a.markdownlong", "a.MD", "CI/x", "a.test", ".gitlab-ci.yml", "x/.agent-ci.yml"];

test("a path token keeps its class", () => {
  const c = make();
  const out = cleanDetail({ files: AWKWARD }, c).files;
  const ext = (p) => { const m = /\.([^.]+)$/.exec(p.slice(p.lastIndexOf("/") + 1)); return m ? m[1] : null; };
  const props = (p) => [old.BATCH_EXCLUDE.test(p), planPatch.TEST_FILE.test(p), planPatch.isDoc(p), p.startsWith("claude/")];
  AWKWARD.forEach((p, i) => {
    assert.match(out[i], PTOKEN, p);
    assert.deepStrictEqual(props(out[i]), props(p), `${p} -> ${out[i]}`);
    if (ext(p)) assert.equal(ext(out[i]), EXTENSIONS.includes(ext(p)) ? ext(p) : "x", `${p} -> ${out[i]}`);
  });
  assert.equal(new Set(out).size, AWKWARD.length);
});

// ---- check ---------------------------------------------------------------------------------------------------------

const planted = (mutate) => {
  const c = make();
  const out = [c.input(wrap({ text: "invented", status: { concerns: ["more invented"] } }))];
  assert.deepStrictEqual(check(out, { kept: c.kept() }), []);
  mutate(out[0].events[0].detail);
  return check(out, { kept: c.kept() });
};

test("check finds a planted string", () => {
  assert.deepStrictEqual(planted((d) => { d.text = "leaked words"; }),
    [{ at: "specs[0].events[0].detail.text", value: "leaked words" }]);
  assert.deepStrictEqual(planted((d) => { d.status.concerns[0] = "leaked words"; }),
    [{ at: "specs[0].events[0].detail.status.concerns[0]", value: "leaked words" }]);
});

test("check finds a planted key", () => {
  assert.deepStrictEqual(planted((d) => { d["leaked words"] = 1; }),
    [{ at: "specs[0].events[0].detail.<key 2>", value: "leaked words" }]);
});

test("check puts no raw key into `at`, also not for what lies under the key", () => {
  const found = planted((d) => { d.status.zqsecret = { zqsecret: "zqsecret words" }; });
  assert.deepStrictEqual(found.map((o) => o.at), ["specs[0].events[0].detail.status.<key 1>",
    "specs[0].events[0].detail.status.<key 1>.<key 0>", "specs[0].events[0].detail.status.<key 1>.<key 0>"]);
  assert.deepStrictEqual(found.map((o) => o.value), ["zqsecret", "zqsecret", "zqsecret words"]);
});

test("check takes a path, id or step only from the shapes it belongs to and only when it is in kept", () => {
  const spec = { spec: { id: PLAN, plan: PLAN }, jobs: [{ id: "alpha:implement1:1" }], tasks: [{ files: ["src/app.js"] }],
    events: [{ detail: { step: "ci_red:1" } }] };
  const kept = [PLAN, "alpha:implement1:1", "src/app.js", "ci_red:1"];
  assert.deepStrictEqual(check([spec], { kept }), []);
  assert.deepStrictEqual(check([spec], { kept: [] }).map((o) => o.at), ["specs[0].spec.id", "specs[0].spec.plan",
    "specs[0].jobs[0].id", "specs[0].tasks[0].files[0]", "specs[0].events[0].detail.step"]);
  // a kept string is not kept text: outside its field it is an offence
  assert.equal(check([{ note: "src/app.js", text: PLAN, log: "ci_red:1" }], { kept }).length, 3);
  // a path token is one only in a path field, and a step is checked by shape even when it is in kept
  assert.equal(check([{ text: "p1.js" }], { kept }).length, 1);
  assert.equal(check([{ step: "leaked words" }], { kept: ["leaked words"] }).length, 1);
  assert.equal(check([{ step: "architect:blocked:1:alpha:fix1:1" }], { kept: ["architect:blocked:1:alpha:fix1:1"] }).length, 1);
});

test("kept() lists the sorted distinct strings kept as they are and not in WORDS", () => {
  const c = make();
  c.input(wrap({ files: ["test/app.test.js", "src/app.js", "src/app.js", "src/invented.js"], step: "ci_red:1", text: "x", reason: "blocked" }));
  c.input(wrap({ step: "integrate" }));
  assert.deepStrictEqual(c.kept(), ["alpha:implement1:1", "ci_red:1", PLAN, "src/app.js", "test/app.test.js"].sort());
});

test("kept() does not list a part of a step that was not kept", () => {
  const c = make();
  const detail = cleanDetail({ step: "core:src/app.js:zqsecret" }, c);
  assert.match(detail.step, TEXT);
  assert.deepStrictEqual(c.kept(), ["alpha:implement1:1", PLAN]);
  // nor does a refused step make another plan's job ids acceptable
  assert.match(cleanDetail({ step: `core:${PLAN2}:zqsecret`, job: "beta:implement1:1" }, c).job, TEXT);
  assert.ok(!c.kept().includes(PLAN2));
  // a step that is kept lists its ids
  cleanDetail({ step: "core:failed_twice:src/app.js" }, c);
  assert.ok(c.kept().includes("src/app.js"));
});

test("skeleton replaces a string that is no engine word, in every field", () => {
  const free = "zqsecret words";
  assert.deepStrictEqual(skeleton({ cmds: [
    { type: free, kind: free, case: free, task: free, tasks: [1, free, { zqsecret: 1 }], tier: free, state: free, step: `${free}:1` },
    { type: "park", task: { zqsecret: 1 }, step: "core:budget:cap" },
  ] }), [["?", "?", "?", "?", [1, "?", "?"], "?", "?", "?"], ["park", null, null, "?", null, null, null, "core"]]);
});

test("skeleton holds the shape of the commands and no free text", () => {
  assert.deepStrictEqual(skeleton({ cmds: [
    { type: "start_job", kind: "fix", task: 2, tier: "standard", findings: "invented", resume_of: "invented" },
    { type: "park", question: "invented", step: "architect:blocked:1:alpha:fix1:1", kind: "architect_park" },
    { type: "escalate", case: "blocked" },
    { type: "set_state", state: "done", outcome: "invented" },
  ] }), [["start_job", "fix", null, 2, null, "standard", null, null], ["park", "architect_park", null, null, null, null, null, "architect"],
    ["escalate", null, "blocked", null, null, null, null, null], ["set_state", null, null, null, null, null, "done", null]]);
  assert.deepStrictEqual(skeleton({ threw: "invented" }), ["threw"]);
});

// ---- bypass attempts -----------------------------------------------------------------------------------------------

const SECRET = "src/secret/customer-list.txt";

test("bypass: recorded text shaped like a path in concerns", () => {
  assert.match(cleanDetail({ status: { concerns: [SECRET] } }).status.concerns[0], TEXT);
});

test("bypass: the same string in files with tracked false", () => {
  const out = cleanDetail({ files: [SECRET] }).files[0];
  assert.match(out, PTOKEN);
  assert.ok(!out.includes("secret") && !out.includes("customer"));
});

test("bypass: a marker in the file extension", () => {
  const files = ["a.zqsecret", "notes/john.zqsecret", "claude/x.zqsecret", "tests/a.zqsecret", "docs/a.test.zqsecret",
    "config/.zqsecret", "a.ZQSECRET", "a.zqsecretlongerthan8", "mail jane@zqsecret.com"];
  const out = cleanDetail({ files, changed: files });
  assert.ok(!/zqsecret|\.com/i.test(JSON.stringify(out)), JSON.stringify(out));
  for (const token of out.files) assert.match(token, /\.x$/);
  const listed = cleanDetail({ files: EXTENSIONS.map((e) => `invented/zqsecret.${e}`) }).files;
  assert.deepStrictEqual(listed.map((t) => t.slice(t.lastIndexOf(".") + 1)), EXTENSIONS);
});

test("bypass: check refuses a path token with a marker in the extension", () => {
  const bad = ["p1.zqsecret", "claude/config/p4155551234.test.acmecorp", "docs/p2.com", "p3.test.zqsecret", "p4.jsx", "p5.MD"];
  assert.deepStrictEqual(check([{ files: bad }], { kept: [] }).map((o) => o.value), bad);
  const good = [...EXTENSIONS, "x"].map((e, i) => `p${i}.${e}`).concat("p1", "p1.test.x", "docs/config/p9");
  assert.deepStrictEqual(check([{ files: good }], { kept: [] }), []);
});

test("bypass: a tracked path in a field named log", () => {
  assert.match(cleanDetail({ log: "src/app.js" }).log, TEXT);
});

test("bypass: text in an object key", () => {
  for (const key of [SECRET, "key#1", "constructor", "7", "alpha:implement1:1"]) {
    const [out] = Object.keys(cleanDetail({ [key]: 1 }));
    assert.match(out, /^key#\d+$/, key);
    assert.notEqual(out, key);
  }
  const proto = cleanDetail(JSON.parse('{"__proto__":{"text":"invented"}}'));
  assert.match(Object.keys(proto)[0], /^key#\d+$/);
});

test("bypass: a string inside a nested array of a new field, and of files", () => {
  assert.match(Object.values(cleanDetail({ fresh: [[[SECRET]]] }))[0][0][0][0], TEXT);
  assert.match(cleanDetail({ files: [[SECRET]] }).files[0][0], TEXT);
  assert.match(cleanDetail({ files: SECRET }).files, TEXT);
  // check looks under new keys, key tokens and key names it does not take
  assert.equal(planted((d) => { d["key#9"] = [[SECRET]]; })[0].at, "specs[0].events[0].detail.key#9[0][0]");
  assert.deepStrictEqual(planted((d) => { d.fresh = [[SECRET]]; }).map((o) => o.value), ["fresh", SECRET]);
});

test("bypass: a WORDS member with a trailing space or another case", () => {
  assert.match(cleanDetail({ reason: "blocked " }).reason, TEXT);
  assert.match(cleanDetail({ reason: "Blocked" }).reason, TEXT);
});

test("bypass: a job id of another project, in its field and in an architect step", () => {
  const out = cleanDetail({ job: "other-repo:implement1:1", step: "architect:blocked:1:other-repo:implement1:1" });
  assert.match(out.job, TEXT);
  assert.equal(out.step, `architect:blocked:1:${out.job}`);
});

test("bypass: the job of an architect step is a kept job id, a text token or nothing", () => {
  const c = make();
  for (const job of ["implement", "   ", "text#1", "invented words: more", "alpha:implement1:1:invented"]) {
    const out = c.input(wrap({ step: `architect:blocked:1:${job}` }));
    assert.match(out.events[0].detail.step, /^architect:blocked:1:text#\d+$/, job);
    assert.notEqual(out.events[0].detail.step, `architect:blocked:1:${job}`);
    assert.deepStrictEqual(check([out], { kept: c.kept() }), []);
  }
  for (const step of ["architect:blocked:1:   ", "architect:blocked:1:implement"]) {
    assert.equal(check([{ step }], { kept: [step] }).length, 1, step);
  }
});

test("bypass: ids that look like a kept one", () => {
  for (const job of ["alpha:invented1:1", "alpha:implement1:1 and more", "more alpha:implement1:1", "alpha:implement1:one", `${PLAN}#invented words`, `${PLAN}#part-2x`]) {
    assert.match(cleanDetail({ job }).job, TEXT, job);
  }
  // the plan of a row other than the spec row is ordinary text
  assert.match(cleanDetail({ rows: [["specs", { plan: PLAN }]] }).rows[0][1].plan, TEXT);
});

test("bypass: a number as a string", () => {
  assert.match(cleanDetail({ task: "42" }).task, TEXT);
});

test("bypass: raw strings that look like tokens get fresh ones", () => {
  const c = make();
  const out = cleanDetail({ text: "text#1", note: "text#3", files: ["p1.js", "p7.js"] }, c);
  assert.match(out.text, TEXT);
  assert.notEqual(out.text, "text#1");
  assert.notEqual(out.note, "text#3");
  assert.notEqual(out.files[0], "p1.js");
  assert.notEqual(out.files[1], "p7.js");
});

// ---- cleaning does not change a decision ---------------------------------------------------------------------------

// Invented inputs that take the old code through every branch that reads a string.
function inputs() {
  const retry = {};
  for (const k of Object.keys(policy.DEFAULT_RETRY)) retry[k] = policy.retryFor({}, k);
  retry.implement.no_retry_on = [...retry.implement.no_retry_on, "invented_reason"];
  const task = (n, extra) => ({ n, subject: `invented subject ${n}`, tier: "standard", files: [`src/invented${n}.js`], verifyCommand: "invented check",
    patch: null, commit: "invented", description: "invented", gate: false, ...extra });
  const tasks = [
    task(1, { tier: "mechanical", patch: "invented patch" }),
    task(2, { tier: "mechanical", review: "skip", files: ["test/invented.test.js", "docs/invented.md"] }),
    task(3, { tier: "mechanical", files: [".github/invented.yml"] }),
    task(4, { review: "skip", files: ["invented_test.go"] }),
    task(5, { leadOnly: true }),
  ];
  const spec = (name, list, tail) => {
    const id = `docs/superpowers/plans/2026-01-01-${name}.md`;
    const jobs = [];
    const events = [];
    const job = (kind, n, tier = "standard") => {
      const row = { id: `${name}:${kind}${n === null ? "" : n}:${jobs.length + 1}`, spec: id, kind, task: n, tier };
      jobs.push(row);
      return row.id;
    };
    const ev = (kind, detail = {}, j = null) => events.push({ seq: events.length + 1, spec: id, kind, job: j, detail });
    tail({ job, ev });
    return { spec: { id, plan: id, runner: null }, ref: "origin/main", tasks: list, jobs, events, retry, retrySource: "default" };
  };
  const done = (status = { status: "done" }, extra = {}) => ({ status, ...extra });
  return [
    spec("alpha", tasks, ({ job, ev }) => {
      ev("spec_started");
      ev("stale_result", { stale: true });
      ev("job_done", done(), job("refresh", null, "frontier"));
      ev("job_done", { applied: false, stage: "apply", reason: "invented", log: "invented" }, job("self_apply", 1, "mechanical"));
      const one = job("implement", 1, "mechanical");
      ev("job_failed", { reason: "invented_reason" }, one);
      ev("job_done", done(undefined), one);
      ev("check_result", { task: 1, ok: false, text: "invented red" });
      ev("check_result", { task: 1, ok: true, changed: ["src/invented1.js"] });
      ev("job_done", done(), job("implement", 2, "mechanical"));
      ev("check_result", { task: 2, ok: true, changed: ["test/invented.test.js", "docs/invented.md"] });
      ev("job_done", done(), job("implement", 3, "mechanical"));
      ev("check_result", { task: 3, ok: true, changed: [".github/invented.yml"] });
      ev("job_done", done(), job("implement", 4));
      ev("check_result", { task: 4, ok: true, changed: ["invented_test.go", "src/other.js"] });
      const review = job("review", null);
      ev("job_done", done({ status: "done", findings: [{ task: 3, severity: "important", text: "invented finding" }, { severity: "minor", text: "x" }] }), review);
      const fix = job("fix", 3, "mechanical");
      ev("job_done", done({ status: "blocked", concerns: ["invented concern"] }, { fix_stats: { lines: 1, files: 1, added: 0, tests_removed: 0 } }), fix);
      const arch = job("architect", 3, "frontier");
      ev("architect_decision", { case: "blocked", decision: "park", ruling: "invented ruling", recommend: { option: "approve", why: "invented", confidence: "low" } }, fix);
      ev("signal", { step: `architect:blocked:3:${fix}`, answer: "approve" });
      ev("job_done", done(), arch);
    }),
    spec("beta", [task(1), task(2)], ({ job, ev }) => {
      ev("spec_started");
      ev("stale_result", { stale: false });
      const one = job("implement", 1);
      ev("job_failed", { reason: "job_timeout" }, one);
      ev("job_failed", { reason: "job_timeout" }, one);
      ev("architect_decision", { case: "failed_twice", decision: "retry_higher_tier", ruling: "invented" }, one);
      const two = job("implement", 1, "frontier");
      ev("job_done", done({ status: "blocked" }), two);
      ev("architect_decision", { case: "blocked", decision: "proceed", ruling: "invented" }, two);
      ev("check_result", { task: 1, ok: true });
      ev("job_done", done(), job("implement", 2));
      ev("check_result", { task: 2, ok: true });
      ev("job_done", done({ status: "done", findings: [] }), job("review", 1));
      ev("job_done", done({ status: "done", findings: [] }), job("review", 2));
      ev("job_done", done({ status: "done", findings: [{ task: 1, severity: "critical", text: "invented" }] }), job("final_review", null, "frontier"));
      ev("job_done", done(), job("fix_wave", null));
      ev("job_done", done({ status: "done", findings: [{ task: 1, severity: "critical", text: "invented" }] }), job("re_review", null, "frontier"));
      ev("architect_decision", { case: "residual_findings", decision: "proceed", ruling: "invented" }, job("fix_wave", null));
      ev("integrated", { outcome: "tests_red_before", command: "invented", rc: 1, log: "invented", failed: { jobs: ["invented"] }, rerun: { state: "still_red", log: "invented" } });
      ev("signal", { step: "integrate", answer: "approve" });
      ev("integrated", { outcome: "ci_red", round: 0, url: "invented", checks: ["invented"], logs: ["invented"], mode: "invented" });
      ev("job_done", done(), job("ci_fix", null));
      ev("integrated", { outcome: "ci_red", round: 1, url: "invented" });
      ev("job_done", done(), job("ci_fix", null));
      ev("integrated", { outcome: "ci_red", round: 2, url: "invented", checks: ["invented"] });
      ev("signal", { step: "ci_red:2", answer: "deny" });
      ev("signal", { step: "core:budget:cap", answer: "approve" });
      ev("signal", { step: "architect:tests_red_after_merge::", answer: "fail", note: "invented note" });
      ev("integrated", { outcome: "invented outcome" });
    }),
  ];
}
test("cleaning does not change a decision's shape", () => {
  const c = cleaner({ tracked: (p) => /^docs\/superpowers\/plans\//.test(p) });
  const raw = freeze(inputs());
  const cleaned = raw.map((s) => c.input(s));
  assert.deepStrictEqual(check(cleaned, { kept: c.kept() }), []);
  assert.ok(!JSON.stringify([cleaned, c.kept()]).includes("invented"));
  const seen = new Set();
  raw.forEach((s, n) => s.events.forEach((e, i) => {
    const before = answer(s, i);
    // every value the old code puts into these fields is an engine word
    assert.ok(!JSON.stringify(before).includes('"?"'), `spec ${n} event ${i}: ${JSON.stringify(before)}`);
    assert.deepStrictEqual(answer(cleaned[n], i), before, `spec ${n} event ${i} (${e.kind})`);
    for (const cmd of before) seen.add(`${cmd[0]}:${cmd[1] || cmd[2] || cmd[6] || ""}`);
  }));
  // the comparison means something only if the histories reach the commands
  for (const want of ["start_job:refresh", "start_job:self_apply", "start_job:implement", "start_job:review", "start_job:fix",
    "start_job:final_review", "start_job:fix_wave", "start_job:re_review", "start_job:ci_fix", "run_check:", "escalate:blocked",
    "escalate:failed_twice", "escalate:residual_findings", "park:architect_park", "park:stop_class", "request_integrate:",
    "set_state:done", "log:review_forced", "ledger:review_skipped", "ledger:lead_task_skipped"]) {
    assert.ok(seen.has(want), want);
  }
});

// The old code's answer to decision i of one spec input, as its shape.
function answer(s, i) {
  const state = freeze(structuredClone({ spec: s.spec, tasks: s.tasks, jobs: s.jobs, events: s.events.slice(0, i + 1), retry: s.retry }));
  try { return skeleton({ cmds: old.decide(state, state.events[i]) }); } catch (e) { return skeleton({ threw: e.message }); }
}

test("cleaning does not change a decision's shape on the inputs rebuilt from the synthetic database", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "replay-clean-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const made = syntheticDb(dir);
  const { specs } = replayInputs(made.db, { repo: made.repo });
  const c = cleaner({ tracked: (p) => p === "src/teapot.js" });
  const cleaned = specs.map((s) => c.input(s));
  assert.deepStrictEqual(check(cleaned, { kept: c.kept() }), []);
  assert.ok(!/teapot plan|cup|kettle|Invented/i.test(JSON.stringify(cleaned)));
  let decisions = 0;
  specs.forEach((s, n) => s.events.forEach((e, i) => {
    assert.deepStrictEqual(answer(cleaned[n], i), answer(s, i), `spec ${n} event ${i} (${e.kind})`);
    decisions += 1;
  }));
  assert.ok(decisions >= 8, String(decisions));
});
