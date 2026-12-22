#!/usr/bin/env node
"use strict";
// replay_fixture.js <db copy> [--out <file>] [--repo <dir>] [--kept]
// Writes the recorded replay fixture: every decide input of the engine-run specs, cleaned (lib/replay/clean.js), with
// the old strategy's commands on the cleaned input, recorded times set to 0. The file goes into a public repo and the
// messages may be copied anywhere, so both hold no recorded text: an error names places. Only --kept prints strings.

const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { engineDir } = require("../lib/engine/paths");
const { inputs } = require("../lib/replay/inputs");
const { cleaner, check, skeleton } = require("../lib/replay/clean");
const { decide } = require("../lib/engine/strategy/spec_driven");

const USAGE = "usage: replay_fixture.js <db copy> [--out <file>] [--repo <dir>] [--kept]";
const PUBLISHED = "origin/main";

// An expected failure: its message holds no recorded text.
class Stop extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

function parseArgs(argv) {
  const opts = { out: path.join(__dirname, "..", "test", "fixtures", "decide_replay.json"), repo: path.join(__dirname, "..", ".."), kept: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--kept") opts.kept = true;
    else if ((argv[i] === "--out" || argv[i] === "--repo") && argv[i + 1] !== undefined) opts[argv[i].slice(2)] = argv[++i];
    else if (argv[i].startsWith("--")) throw new Stop(USAGE, 2);
    else rest.push(argv[i]);
  }
  if (rest.length !== 1) throw new Stop(USAGE, 2);
  return { ...opts, db: rest[0] };
}

// .native gives the path in the case the disk holds it, so another case cannot slip past `under` on macOS
const real = (p) => { try { return fs.realpathSync.native(p); } catch (_) { return path.resolve(p); } };
const under = (p, dir) => p.startsWith(dir + path.sep);

// The paths origin/main lists. A path is kept in the fixture only when it is one of them: published already.
function published(repo) {
  const git = (...args) => cp.spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 1 << 26 });
  const listed = git("rev-parse", "--verify", "-q", `refs/remotes/${PUBLISHED}`).status === 0
    ? git("ls-tree", "-r", "-z", "--full-tree", "--name-only", `refs/remotes/${PUBLISHED}`) : null;
  if (!listed || listed.status !== 0) throw new Stop(`no ${PUBLISHED} in ${repo}, so no path counts as published; nothing written`);
  return new Set(listed.stdout.split("\0").filter(Boolean));
}

// inputs() names a spec with no plan by its id and plan path, which are recorded text: its row stands for them.
function readInputs(dbFile, repo) {
  try {
    return inputs(dbFile, { repo });
  } catch (e) {
    const m = /^replay: no plan for spec (.*) \(/s.exec(e.message);
    if (!m) throw e;
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(dbFile, { readOnly: true });
    const ids = db.prepare("SELECT id FROM specs WHERE COALESCE(runner,'engine')!='lead' ORDER BY created_at").all().map((r) => String(r.id));
    db.close();
    throw new Stop(`replay: no plan for spec in row ${ids.indexOf(m[1])} (engine-run specs by created_at, from 0); nothing written`);
  }
}

const json = (v) => JSON.parse(JSON.stringify(v));

// The old strategy's answer to each event, as core.js stateFor gives it the events so far.
function answers(input) {
  return input.events.map((event, i) => {
    const state = json({ spec: input.spec, tasks: input.tasks, jobs: input.jobs, events: input.events.slice(0, i + 1), retry: input.retry });
    try {
      return { cmds: decide(state, json(event)) };
    } catch (e) {
      return { threw: e.message };
    }
  });
}

// The engine's recorded times, at any depth. The fixture is public and `decide` reads none of them: they become 0.
// A null stays null, since whether a time is set may matter.
const TIME_KEY = /^ts$|_at$|^needs_you_since$/;
// An epoch time, in seconds or milliseconds, is at least this large. One left under any other name stops the script.
const MAY_BE_A_TIME = 1e9;

function zeroTimes(v) {
  if (!v || typeof v !== "object") return;
  for (const [k, x] of Object.entries(v)) {
    if (TIME_KEY.test(k) && typeof x === "number") v[k] = 0;
    else zeroTimes(x);
  }
}

// Where `v` holds such a number. The keys are the cleaner's, so a path holds no recorded text.
function largeNumbers(v, at, out = []) {
  if (typeof v === "number" && Math.abs(v) >= MAY_BE_A_TIME) out.push(at);
  else if (Array.isArray(v)) v.forEach((x, i) => largeNumbers(x, `${at}[${i}]`, out));
  else if (v && typeof v === "object") Object.entries(v).forEach(([k, x]) => largeNumbers(x, `${at}.${k}`, out));
  return out;
}

// Written beside the target and then renamed over it: a write that fails leaves the old file as it was.
function replaceFile(file, text) {
  const tmp = `${file}.tmp-${process.pid}`;
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

// One line per place; main puts the script's name before the first.
function stopAt(what, places) {
  if (places.length) throw new Stop(`${places.map((at) => `${what}: ${at}`).join("\nreplay_fixture: ")}\nnothing written`);
}

// Test-only switch (engine_replay.test.js): spoils the cleaned input so that the guards below can be seen to stop.
function spoilForTest(input, how) {
  if (how === "leak") input.spec.branch = "zqsecret";
  if (how === "throw") input.retry = {};
  if (how !== "severity") return;
  for (const event of input.events) {
    for (const f of (event.detail.status && event.detail.status.findings) || []) f.severity = "text#999999";
  }
}

function clean(raw, tracked) {
  const c = cleaner({ tracked: (p) => tracked.has(p) });
  const specs = raw.map((input) => {
    // Zeroed by their recorded names (the cleaner renames a key it does not know), on a copy: the raw input keeps its
    // times, so the comparison with its answers shows that no time is read.
    const timed = structuredClone(input);
    zeroTimes(timed);
    const out = json(c.input(timed));
    spoilForTest(out, process.env.REPLAY_FIXTURE_TEST_BREAK);
    return out;
  });
  return { specs, kept: c.kept() };
}

// The old strategy's commands on the cleaned inputs, once each decision is shown to have the shape of the raw one.
function commandsOf(raw, specs) {
  return specs.map((input, s) => {
    const before = answers(raw[s]);
    return answers(input).map((after, i) => {
      const where = `specs[${s}] seq ${raw[s].events[i].seq}; nothing written`;
      // a throw answers nothing: two different ones would compare equal, and the message may quote the input
      if (before[i].threw !== undefined) throw new Stop(`the old code throws on the recorded input: ${where}`);
      const was = JSON.stringify(skeleton(before[i]));
      // "?" stands for any unknown string, so two that differ would compare equal
      if (was.includes('"?"')) throw new Stop(`a decision holds an unknown string, so it cannot be compared: ${where}`);
      if (was !== JSON.stringify(skeleton(after))) throw new Stop(`cleaning changes a decision: ${where}`);
      return json(after.cmds); // neither side threw: a throw on one side only is a different skeleton
    });
  });
}

const lines = (list) => (list.length ? `[\n${list.map((x) => JSON.stringify(x)).join(",\n")}]` : "[]");

// One line per task, job, event and command list, so that a later diff is per decision.
function render({ version, made, kept, specs }) {
  const one = (x) => [`{"spec":${JSON.stringify(x.spec)}`, `"ref":${JSON.stringify(x.ref)}`, `"tasks":${lines(x.tasks)}`,
    `"jobs":${lines(x.jobs)}`, `"retry":${JSON.stringify(x.retry)}`, `"events":${lines(x.events)}`,
    `"commands":${lines(x.commands)}}`].join(",\n");
  return `{"version":${version},\n"made":${JSON.stringify(made)},\n"kept":${JSON.stringify(kept)},\n"specs":[\n${specs.map(one).join(",\n")}\n]}\n`;
}

function build(opts) {
  if (under(path.resolve(opts.db), path.resolve(engineDir())) || under(real(opts.db), real(engineDir()))) {
    throw new Stop("give a copy, not the live database", 2);
  }
  const tracked = published(opts.repo);
  const { specs: raw, maxSeq } = readInputs(opts.db, opts.repo);
  const { specs, kept } = clean(raw, tracked);
  const commands = commandsOf(raw, specs);
  const outside = check(specs, { kept });
  stopAt("outside the shapes", outside.map((o) => o.at));
  const made = {
    decisions: commands.reduce((n, list) => n + list.length, 0),
    specs: specs.length,
    max_seq: maxSeq,
    refs: { [PUBLISHED]: raw.filter((x) => x.ref === PUBLISHED).length, other: raw.filter((x) => x.ref !== PUBLISHED).length },
    retry: { recorded: raw.filter((x) => x.retrySource === "recorded").length, default: raw.filter((x) => x.retrySource !== "recorded").length },
  };
  // a ref may be a private branch name: only origin/main is written as it is, any other one as the cleaner's token
  const out = specs.map((x, s) => ({ spec: x.spec, ref: raw[s].ref === PUBLISHED ? PUBLISHED : x.ref, tasks: x.tasks, jobs: x.jobs,
    retry: x.retry, events: x.events, commands: commands[s] }));
  stopAt("a number that may be a recorded time", [...largeNumbers(made, "made"), ...largeNumbers(out, "specs")]);
  return { made, kept, text: render({ version: 1, made, kept, specs: out }) };
}

function main(argv) {
  try {
    const opts = parseArgs(argv);
    const { made, kept, text } = build(opts);
    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    replaceFile(opts.out, text);
    process.stdout.write(`replay_fixture: ${made.decisions} decisions, ${made.specs} specs, ${made.refs[PUBLISHED]} plans from ${PUBLISHED}, ` +
      `${made.refs.other} elsewhere; retry rows recorded for ${made.retry.recorded} specs, defaults for ${made.retry.default}; ` +
      `wrote ${opts.out} (${Buffer.byteLength(text)} bytes)\n`);
    if (opts.kept) for (const s of kept) process.stdout.write(`${s}\n`);
    return 0;
  } catch (e) {
    // any other error's message may quote the database or a plan: only its code or class is printed
    const safe = e instanceof Stop || /^replay( clean)?: (not a git repository|input\b)/.test(e.message);
    process.stderr.write(`replay_fixture: ${safe ? e.message : `failed (${e.code || e.name}); nothing written`}\n`);
    return e instanceof Stop ? e.code : 1;
  }
}

module.exports = { main };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
