"use strict";
// Task 1 (engine-keeps-going): scratch and hold_allow_paths targets are not "outside the worktree".
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const hold = require("../lib/engine/hold");

const uid = process.getuid();
const R = `/tmp/claude-${uid}/s/hold-test-${process.pid}`;   // the session dir, as /tmp spells it
const T = `${R}/scratchpad`;                                  // <T>
let S, RR, root, wt;                                          // <S>: the realpath (/private/tmp on macOS); set in before()
test.before(() => {
  fs.mkdirSync(`${T}/x`, { recursive: true });
  S = fs.realpathSync(T);
  RR = path.dirname(S);
  fs.mkdirSync(`${RR}/outside`);
  fs.symlinkSync(os.homedir(), `${S}/home`);         // a symlink out of the scratchpad
  fs.symlinkSync(`${RR}/outside`, `${RR}/linkpad`);  // a sibling symlink beside it
  root = fs.mkdtempSync(path.join(os.tmpdir(), "scratch-"));
  wt = path.join(root, "wt");
  fs.mkdirSync(wt);
});
test.after(() => { fs.rmSync(R, { recursive: true, force: true }); if (root) fs.rmSync(root, { recursive: true, force: true }); });

const RULES = hold.rulesFor({});
const sub = (s) => s.replaceAll("<S>", S).replaceAll("<T>", T).replaceAll("<R>", RR).replaceAll("<UID>", String(uid));
const call = (tool, target) => (tool === "Bash"
  ? { tool_name: "Bash", tool_input: { command: sub(target) }, cwd: wt }
  : { tool_name: "Write", tool_input: { file_path: sub(target), content: "" }, cwd: wt });

// [tool, target, held]
const ROWS = [
  ["Bash", "rm -rf <S>/x", false], ["Bash", "rm -rf <T>/x", false], ["Bash", "rm -rf <S>/x/*", false],
  ["Write", "<S>/x/a.txt", false], ["Write", "<T>/x/a.txt", false],
  ["Bash", "rm -rf <S>", true], ["Bash", "rm -rf <S>/", true],
  ["Bash", "rm -rf <S>/..", true], ["Bash", "rm -rf <S>/x/../..", true], ["Write", "<S>/../a.txt", true],
  ["Bash", "rm -rf <S>/home/Documents", true], ["Bash", "rm -rf <S>/home/", true], ["Write", "<S>/home/a.txt", true],
  ["Bash", "rm -rf <S>/home/../x", true],
  ["Bash", "rm -rf <R>/linkpad/x", true], ["Write", "<R>/linkpad/a.txt", true],
  ["Bash", "rm -rf /tmp/claude-0/s/a/scratchpad/x", true], ["Bash", "rm -rf /tmp/claude-<UID>x/s/a/scratchpad/x", true],
  ["Bash", "rm -rf /tmp/claude-<UID>/s/scratchpad/x", true], ["Bash", "rm -rf /tmp/x", true], ["Write", "/tmp/a.txt", true],
  ["Bash", "rm -rf $TMPDIR/..", true],
  ["Bash", "rm -rf <S>/{a,..}", true],
  ["Bash", "rm -rf <S>/x ~/Documents", true],
];
test("the table has 24 rows", () => assert.equal(ROWS.length, 24));

for (const [tool, target, held] of ROWS) {
  test(`${held ? "held" : "pass"}: ${tool === "Bash" ? "" : "Write "}${target}`, () => {
    const m = hold.match(RULES, call(tool, target), wt);
    if (held) assert.ok(m, "should be held"); else assert.equal(m && m.id, null);
  });
}

test("an allow path exempts what is below it and not itself", () => {
  const allowed = path.join(root, "allowed");
  fs.mkdirSync(path.join(allowed, "x"), { recursive: true });
  const allow = hold.allowRoots({ hold_allow_paths: [allowed] }, wt, wt);
  const b = (c) => ({ tool_name: "Bash", tool_input: { command: c }, cwd: wt });
  assert.equal(hold.match(RULES, b(`rm -rf ${allowed}/x`), wt, allow), null);
  assert.equal(hold.match(RULES, { tool_name: "Write", tool_input: { file_path: `${allowed}/x/a.txt` }, cwd: wt }, wt, allow), null);
  assert.equal(hold.match(RULES, b(`rm -rf ${allowed}`), wt, allow).id, "rm_recursive_outside");
  assert.equal(hold.match(RULES, b(`rm -rf ${allowed}/../x`), wt, allow).id, "rm_recursive_outside");
});

test("a hold_allow_paths entry of /, HOME, an ancestor of the worktree or a relative path is ignored", () => {
  const entries = ["/", os.homedir(), root, path.dirname(root), "relative/dir", 5];
  const lines = [];
  const orig = process.stderr.write;
  process.stderr.write = (s) => { lines.push(String(s)); return true; };
  let allow;
  try { allow = hold.allowRoots({ hold_allow_paths: entries }, wt, wt); } finally { process.stderr.write = orig; }
  assert.deepEqual(allow, []);
  for (const e of entries) assert.ok(lines.includes(`engine hold: hold_allow_paths entry ignored: ${e}\n`), String(e));
  assert.equal(hold.match(RULES, { tool_name: "Bash", tool_input: { command: `rm -rf ${root}/x` }, cwd: wt }, wt, allow).id, "rm_recursive_outside");
});

test("hold_allow_paths that is not a list throws in loadConfig", () => {
  const repo = fs.mkdtempSync(path.join(root, "repo-"));
  fs.mkdirSync(path.join(repo, "docs/superpowers"), { recursive: true });
  fs.writeFileSync(path.join(repo, "docs/superpowers/engine.json"), '{"hold_allow_paths":"x"}');
  assert.throws(() => require("../lib/engine/policy").loadConfig(repo), /hold_allow_paths must be a list/);
  fs.writeFileSync(path.join(repo, "docs/superpowers/engine.json"), '{"hold_allow_paths":["/a"]}');
  assert.deepEqual(require("../lib/engine/policy").loadConfig(repo).hold_allow_paths, ["/a"]);
});

test("allow roots are computed lazily: not for a call no outside rule judges, once for one that does", () => {
  let n = 0;
  const lazy = () => { n++; return []; };
  assert.equal(hold.match(RULES, { tool_name: "Bash", tool_input: { command: "ls" }, cwd: wt }, wt, lazy), null);
  assert.equal(hold.match(RULES, { tool_name: "Bash", tool_input: { command: "rm -rf build" }, cwd: wt }, wt, lazy), null);
  assert.equal(n, 0);
  assert.ok(hold.match(RULES, { tool_name: "Bash", tool_input: { command: "rm -rf /tmp/x /tmp/y" }, cwd: wt }, wt, lazy));
  assert.equal(n, 1);
});

// Task 2: leading literal assignments. [call, held]; <S> is the scratchpad realpath
const ASSIGN = [
  ["S=<S>/x; rm -rf $S", false], ["S=<S>/x; rm -rf ${S}", false], ['S="<S>/x"; rm -rf "$S"', false],
  ["S='<S>/x' && rm -rf $S/sub", false],
  ["S=<S>/x; mkdir -p $S; node t.js; rm -rf $S", false], ["S=<S>/x; cd /; rm -rf $S", false],
  ["S=<S>/x; rm -rf ${S}/..", true], ["S=<S>/x; rm -rf $S/../../..", true], ['S=<S>/x; rm -rf "$S"/../..', true],
  ["S=<S>/x; S=/; rm -rf $S", true],
  ["S=<S>/x; S=$(echo /); rm -rf $S", true], ["S=$(echo <S>/x); rm -rf $S", true], ["S=`echo /`; rm -rf $S", true],
  ["S=<S>/x rm -rf $S", true],
  ["false && S=<S>/x; rm -rf $S", true], ["if false; then S=<S>/x; fi; rm -rf $S", true], ["(S=<S>/x); rm -rf $S", true],
  ["S=<S>/x; read S; rm -rf $S", true], ["S=<S>/x; S+=/../..; rm -rf $S", true], ["S=<S>/x; export S=/; rm -rf $S", true],
  ["S=<S>/x; eval \"$(printf 'S%s' =/)\"; rm -rf $S", true], ["S=<S>/x; . ./f.sh; rm -rf $S", true],
  ["S=<S>/x; bash -c 'rm -rf $S/y'", true],
  ["S=<S>/x; rm -rf $SS", true], ["S=<S>/x; rm -rf $S ~/Documents", true], ["S=<S>/x; rm -rf $S/{a,..}", true],
  ["S=<S>/*; rm -rf $S", true],
];
test("the assignment table has 27 calls", () => assert.equal(ASSIGN.length, 27));
for (const [command, held] of ASSIGN) {
  test(`${held ? "held" : "pass"}: ${command}`, () => {
    const m = hold.match(RULES, call("Bash", command), wt);
    if (held) assert.ok(m, "should be held"); else assert.equal(m, null);
  });
}
test("leadingAssignments: the run, once-only names, quote state", () => {
  const la = (c, at = c.length) => [...hold.leadingAssignments(c, at)];
  assert.deepEqual(la("A=1; B='x/y' && C=\"z\"\nrm", 22), [["A", "1"], ["B", "x/y"], ["C", "z"]]);
  assert.deepEqual(la("A=1; A=2; B=3; rm"), [["B", "3"]]);
  assert.deepEqual(la("A=1 rm"), []);
  assert.deepEqual(la("A=1; echo 'rm"), []);
});

// Fix round 1: every rm is judged; an `ln` in the command voids the scratch/allow exemption
const MORE = [
  ["S=<S>/x; rm -rf $S; rm -rf /", true], ["rm -rf build; rm -rf /", true], ["rm -rf <S>/a; rm -rf <S>/b", false],
  ["rm -rf build && rm -rf /tmp/x", true],
  ["ln -s / <S>/l; rm -rf <S>/l/", true], ["true && ln -s / <S>/l && rm -rf <S>/l/", true], ["echo | /bin/ln -s / <S>/l; rm -rf <S>/l/", true],
  ["rm -rf <S>/l", false],
];
test("the fix-round table has 8 calls", () => assert.equal(MORE.length, 8));
for (const [command, held] of MORE) {
  test(`${held ? "held" : "pass"}: ${command}`, () => {
    const m = hold.match(RULES, call("Bash", command), wt);
    if (held) assert.ok(m, "should be held"); else assert.equal(m, null);
  });
}

// ---- leak check ----------------------------------------------------------------------------------------------------

test("leak check: the real engine directory was not touched", () => {
  const real = path.join(os.homedir(), ".local/state/agent-board/engine");
  assert.equal(fs.existsSync(real) && fs.readdirSync(real).some((f) => f.startsWith("scratch.") || f.startsWith("hold-test")), false);
});
