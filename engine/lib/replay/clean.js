"use strict";
// Turns a replay input (inputs.js) into one with no recorded text that `decide` answers the same way, and checks it.
// The fixture made with this goes into a public repo, so the gate is default deny: a string stays only in one of the
// shapes below, and everything else becomes a token. `decide` compares strings only with each other (the same text is
// the same token) or with literals of its own (WORDS).

const { BATCH_EXCLUDE } = require("../engine/strategy/spec_driven");
const { TEST_FILE, isDoc } = require("../plan_patch");
const { specSlug } = require("../engine/paths");

const list = (s) => Object.freeze([...new Set(s.trim().split(/\s+/))]);

// Every literal the spec-driven strategy compares with or writes, and the engine's other fixed words. Written out
// rather than read from the source: a word is kept because someone put it here.
const WORDS = list(`
  added approve architect_park architect blocked bounce ci_exhausted ci_fix ci_red critical deferred deny done escalate
  fail_spec fail failed_twice files final_review fix_round fix_rounds_exhausted fix_wave fix frontier implement important
  integrate integrating lead_task_skipped ledger lines log mechanical model_limit object park pass proceed re_review
  record_ruling refresh refused request_integrate residual_findings retry_higher_tier review_forced review_skipped review
  run_check self_apply set_state skip stale standard start_job stop_class string tests_red_after_merge tests_red_before
  tests_red tests_removed trust_dialog verify_red
  still_red none high medium low specs retry_policies usage_limit
  spec_started stale_result job_done job_failed check_result architect_decision integrated signal
`);

// The engine's own field names: table columns, the replay input's fields, and what the strategy, evidence.question and
// plan(spec) read or write. The job kinds are keys too (the retry table).
const KEYS = list(`
  id position runner integration push batch state outcome worktree branch plan strategy backend policy_version policy_hash
  base created_at updated_at gate budget_attempts budget_tokens spent_attempts spent_tokens
  spec kind task tier model effort attempt brief report window pane session_id head tools mcp started_at ended_at
  needs_you_since needs_you_total detail tokens
  seq ts job
  max_attempts backoff_s timeout_min no_retry_on on_exhausted
  ref tasks jobs events retry retrySource rows table row
  n subject files verifyCommand review leadOnly patch commit description
  type name d case round findings resume_of bounce mode logs url checks question step site options recommendation
  recommend option why confidence text cost_if_wrong by patch_failed stage reason log fix_stats lines added tests_removed
  severity status verdict concerns applied changed ok stale ruling decision answer note architect_job
  command rc failed tail rerun
  implement fix fix_wave refresh ci_fix self_apply final_review re_review architect fix_round
`);

const words = new Set(WORDS);
const keys = new Set(KEYS);
const PATH_KEYS = new Set(["files", "changed"]);
const ID_KEYS = new Set(["id", "job", "spec", "architect_job"]);

const TEXT_TOKEN = /^text#\d+$/;
const KEY_TOKEN = /^key#\d+$/;
const PATH_TOKEN = /^(docs\/|claude\/)?(config\/)?p[0-9]+(\.test)?(\.[a-z0-9]{1,8})?$/;
const JOB_ID = /^([^:]+):([a-z_]+?)\d*:\d+$/;
const PART = /^(.*)#part-\d+$/;

const blank = (s) => /^\s*$/.test(s);
const isPlain = (v) => Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null;
const isScalar = (v) => v === null || v === undefined || typeof v === "number" || typeof v === "boolean";

// How the strings under `key` are read. `specRow`: the object is the input's own specs row.
function fieldOf(key, specRow) {
  if (PATH_KEYS.has(key)) return "paths";
  if (ID_KEYS.has(key) || (specRow && key === "plan")) return "id";
  return key === "step" ? "step" : null;
}

// Whether `rest` (what follows `core:`) is words, digits and ids joined by colons. An id may hold colons itself.
function coreParts(rest, isId) {
  const parts = rest.split(":");
  const from = (i) => {
    for (let j = i + 1; j <= parts.length; j++) {
      const piece = parts.slice(i, j).join(":");
      if ((words.has(piece) || /^\d+$/.test(piece) || isId(piece)) && (j === parts.length || from(j))) return true;
    }
    return false;
  };
  return from(0);
}

// The step with every part checked, or null when it has no accepted shape. `jobPart` answers for the job of an
// architect step: the string to put there, or null.
function stepShape(s, isId, jobPart) {
  if (s === "integrate" || /^ci_red:\d+$/.test(s)) return s;
  if (s.startsWith("core:")) return coreParts(s.slice(5), isId) ? s : null;
  const [head, kase, n, ...rest] = s.split(":");
  if (head !== "architect" || !rest.length || !words.has(kase) || !/^\d*$/.test(n)) return null;
  const job = rest.join(":");
  const put = job === "" ? "" : jobPart(job);
  return put === null ? null : `architect:${kase}:${n}:${put}`;
}

function cleaner({ tracked }) {
  const texts = new Map();
  const paths = new Map();
  const names = new Map();
  const kept = new Set();
  const slugs = new Set();
  const ids = new Set();

  // A token never equals the string it stands for, so a raw string that looks like one is not kept.
  const token = (map, raw, make) => {
    if (!map.has(raw)) {
      let n = map.size + 1;
      while (make(n) === raw || (map.used || (map.used = new Set())).has(make(n))) n += 1;
      (map.used || (map.used = new Set())).add(make(n));
      map.set(raw, make(n));
    }
    return map.get(raw);
  };
  const text = (s) => token(texts, s, (n) => `text#${n}`);

  // A path token keeps what the code asks of a path. A test file without an extension gets one (`.x`), since
  // `.test.` is the only test mark the token's shape has.
  const pathToken = (p) => token(paths, p, (n) => {
    const top = p.startsWith("claude/") ? "claude/" : p.startsWith("docs/") ? "docs/" : "";
    const excluded = BATCH_EXCLUDE.test(p) ? "config/" : "";
    const m = /\.([a-z0-9]{1,8})$/.exec(p.slice(p.lastIndexOf("/") + 1));
    const test = TEST_FILE.test(p);
    const ext = m ? `.${m[1]}` : test ? ".x" : isDoc(p) && !top ? ".md" : "";
    return `${top}${excluded}p${n}${test ? ".test" : ""}${ext}`;
  });

  const keep = (s) => { kept.add(s); return s; };

  // A spec id or plan path of a tracked plan, or a job id of such a spec; null for anything else.
  const keptId = (s) => {
    if (ids.has(s)) return s;
    const plan = tracked(s) ? s : (PART.exec(s) || [])[1];
    if (plan !== undefined && (plan === s || tracked(plan))) {
      slugs.add(specSlug(s));
      ids.add(s);
      return keep(s);
    }
    const m = JOB_ID.exec(s);
    if (m && slugs.has(m[1]) && words.has(m[2])) {
      ids.add(s);
      return keep(s);
    }
    return null;
  };
  const idValue = (s) => (words.has(s) || blank(s) ? s : keptId(s) || text(s));

  function string(s, field) {
    if (blank(s)) return s;
    if (field === "step") {
      // an architect step's job is a kept id or a token, never a word or a blank
      const out = stepShape(s, (p) => keptId(p) !== null, (p) => keptId(p) || text(p));
      if (out === null) return words.has(s) ? s : text(s);
      return words.has(out) ? out : keep(out);
    }
    if (words.has(s)) return s;
    if (field === "path") return tracked(s) ? keep(s) : pathToken(s);
    if (field === "id") return idValue(s);
    return text(s);
  }

  function walk(v, field, at) {
    if (typeof v === "string") return string(v, field);
    if (isScalar(v)) return v;
    if (typeof v !== "object" || !isPlain(v)) throw new Error(`replay clean: ${at} is not plain data`);
    if (Array.isArray(v)) return v.map((x, i) => walk(x, field === "paths" && typeof x === "string" ? "path" : null, `${at}[${i}]`));
    return Object.fromEntries(Object.entries(v).map(([k, x]) => {
      const key = keys.has(k) ? k : token(names, k, (n) => `key#${n}`);
      const row = at === "input" && k === "spec";
      return [key, walk(x, row ? "specRow" : fieldOf(k, field === "specRow"), `${at}.${key}`)];
    }));
  }

  return {
    input(specInput) {
      // the spec's own id first: its slug is what the job ids are read against
      const id = specInput && specInput.spec && specInput.spec.id;
      if (typeof id === "string") idValue(id);
      return walk(specInput, null, "input");
    },
    kept: () => [...kept].sort(),
  };
}

// Every string or key of `specInputs` outside the accepted shapes, as {at, value}. It asks git nothing: a path, id or
// step that is not a word or a token is accepted only when it is in `kept`.
function check(specInputs, { kept }) {
  const allowed = new Set(kept);
  const isId = (s) => allowed.has(s);
  const jobPart = (s) => (!words.has(s) && !blank(s) && (isId(s) || TEXT_TOKEN.test(s)) ? s : null);
  const out = [];

  function ok(s, field) {
    if (blank(s) || words.has(s)) return true;
    if (field === "path") return PATH_TOKEN.test(s) || isId(s);
    if (TEXT_TOKEN.test(s)) return true;
    if (field === "id") return isId(s);
    if (field === "step") return isId(s) && stepShape(s, isId, jobPart) === s;
    return false;
  }

  function walk(v, field, at) {
    if (typeof v === "string") {
      if (!ok(v, field)) out.push({ at, value: v });
      return;
    }
    if (isScalar(v)) return;
    if (typeof v !== "object" || !isPlain(v)) {
      out.push({ at, value: `(${typeof v}, not plain data)` });
      return;
    }
    if (Array.isArray(v)) {
      v.forEach((x, i) => walk(x, field === "paths" && typeof x === "string" ? "path" : null, `${at}[${i}]`));
      return;
    }
    for (const [k, x] of Object.entries(v)) {
      if (!keys.has(k) && !KEY_TOKEN.test(k)) out.push({ at: `${at}.${k}`, value: k });
      const row = /^specs\[\d+\]$/.test(at) && k === "spec";
      walk(x, row ? "specRow" : fieldOf(k, field === "specRow"), `${at}.${k}`);
    }
  }

  specInputs.forEach((s, i) => walk(s, null, `specs[${i}]`));
  return out;
}

// The shape of a decision, without its free text.
function skeleton(result) {
  if (result.threw !== undefined) return ["threw"];
  const at = (v) => (v === undefined ? null : v);
  return result.cmds.map((c) => [c.type, at(c.kind), at(c.case), at(c.task), at(c.tasks), at(c.tier), at(c.state),
    typeof c.step === "string" ? c.step.split(":")[0] : null]);
}

module.exports = { WORDS, KEYS, cleaner, check, skeleton };
