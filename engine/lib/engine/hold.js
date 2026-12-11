"use strict";
// Approval holds (spec 13): the rules, the matcher and the PreToolUse decision. Loads ./db (node:sqlite) only after a rule matched.
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const os = require("node:os");
const crypto = require("node:crypto");
const policy = require("./policy");

const GIT = "(?:^|[;&|(`'\"]|\\$\\(|\\b(?:env|command|exec|nohup|time|xargs)\\s+(?:\\S+=\\S*\\s+)*|\\s)(?:\\S*/)?git"
  + "(?:\\s+(?:-C\\s+\\S+|-c\\s+\\S+|--[a-z-]+(?:=\\S+)?|-[pP]))*\\s+";
const LEAD = "(?:^|[;&|(`'\"\\s])(?:\\S*/)?";

const DEFAULT_HOLDS = [
  { id: "git_push", tool: "Bash", pattern: GIT + "push\\b", outside_worktree: false },
  { id: "git_reset_hard", tool: "Bash", pattern: GIT + "reset\\b(?=[^;&|]*\\s--hard\\b)", outside_worktree: false },
  { id: "git_branch_force_delete", tool: "Bash", outside_worktree: false,
    pattern: GIT + "branch\\b(?=[^;&|]*\\s(?:-[a-zA-Z]*D[a-zA-Z]*|--delete\\s+--force|--force\\s+--delete|-d\\s+--force|-f\\s+-d|-df|-fd)(?:\\s|$))" },
  { id: "git_clean", tool: "Bash", pattern: GIT + "clean\\b", outside_worktree: false },
  { id: "rm_recursive_outside", tool: "Bash", pattern: LEAD + "rm\\s+(?:(?:-[a-zA-Z]+|--[a-z-]+)\\s+)*(?:-[a-zA-Z]*[rR][a-zA-Z]*|--recursive)(?=\\s|$)", outside_worktree: true },
  { id: "write_outside", tool: "Write|Edit|MultiEdit|NotebookEdit", pattern: ".*", outside_worktree: true },
  { id: "pr_merge", tool: "Bash", pattern: LEAD + "(?:glab\\s+mr\\s+merge|gh\\s+pr\\s+merge)\\b", outside_worktree: false },
];

function compile(rule, id) {
  return { id, tool: new RegExp(`^(?:${rule.tool})$`), pattern: new RegExp(rule.pattern), outside: !!rule.outside_worktree };
}

// The defaults, then the config rules, then the protected set of the improvement loop (`repo`'s protected.txt; none
// without a repo or without the file).
function rulesFor(config, repo) {
  const out = DEFAULT_HOLDS.map((r) => compile(r, r.id));
  ((config && config.holds) || []).forEach((r, i) => {
    try { out.push(compile(r, `config:${i}`)); } catch (e) { throw new Error(`bad hold rule ${i}: ${e.message}`); }
  });
  if (repo) {
    require("../improve").protectedHolds(repo).forEach((r, i) => {
      try { out.push(compile(r, `improve_protected:${i}`)); } catch (e) { throw new Error(`bad protected rule ${i}: ${e.message}`); }
    });
  }
  return out;
}

function realpathDeep(p) {
  let rest = [];
  let cur = path.resolve(p);
  for (;;) {
    try { return path.join(fs.realpathSync(cur), ...rest); } catch (e) {
      const up = path.dirname(cur);
      if (up === cur) return path.join(cur, ...rest);
      rest = [path.basename(cur), ...rest];
      cur = up;
    }
  }
}

const isOutside = (p, worktree) => {
  const wt = realpathDeep(worktree);
  const r = realpathDeep(p);
  return !(r === wt || r.startsWith(wt + path.sep));
};

// Scratch: strictly below a scratchpad dir of this user (the uid is a literal in the pattern, not \d+).
const isScratch = (real, uid = process.getuid()) => new RegExp(`^/(private/)?tmp/claude-${Number(uid)}/s/[^/]+/scratchpad/.+`).test(real);

const isBelow = (real, root) => real.startsWith(root.endsWith(path.sep) ? root : root + path.sep);
const SEG = /^[A-Za-z0-9._@%+=:,-]+$/;
const LAST_SEG = /^[A-Za-z0-9._@%+=:,*-]+$/;

// A target the hold does not judge as outside: written absolute with no `.`/`..` segment; for a Bash word only plain
// segments (the last may hold `*`); and its realpath strictly below a scratchpad or an accepted allow root. Fail closed.
function exemptTarget(written, base, { shell = false, allow = [] } = {}) {
  if (typeof written !== "string" || !path.isAbsolute(written)) return false;
  const segs = written.split("/").filter((x) => x !== "");
  if (segs.some((x) => x === "." || x === "..")) return false;
  if (shell && !segs.every((x, i) => (i === segs.length - 1 ? LAST_SEG : SEG).test(x))) return false;
  const real = realpathDeep(written);
  return isScratch(real) || allow.some((root) => isBelow(real, root));
}

// The accepted hold_allow_paths entries, as realpaths. An entry is ignored (one stderr line) unless it is absolute and
// is not `/`, HOME or an ancestor of it, nor the main checkout, the worktree or an ancestor of either.
function allowRoots(config, repo, worktree) {
  const out = [];
  const home = realpathDeep(process.env.HOME || os.homedir());
  const protectedDirs = [home, repo, worktree].filter(Boolean).map(realpathDeep);
  for (const entry of (config && config.hold_allow_paths) || []) {
    const ok = typeof entry === "string" && path.isAbsolute(entry) && (() => {
      const r = realpathDeep(entry);
      return r !== path.parse(r).root && !protectedDirs.some((d) => d === r || isBelow(d, r));
    })();
    if (ok) out.push(realpathDeep(entry));
    else process.stderr.write(`engine hold: hold_allow_paths entry ignored: ${entry}\n`);
  }
  return out;
}

const callPath = (input) => (input && (input.file_path || input.notebook_path || input.path)) || null;

const ASSIGN_STMT = /\s*([A-Za-z_][A-Za-z0-9_]*)=(?:'([A-Za-z0-9._@%+=:,\/-]*)'|"([A-Za-z0-9._@%+=:,\/-]*)"|([A-Za-z0-9._@%+=:,\/-]*))[ \t]*(?:;|&&|\n)/y;
const LN = /(?:^|[\s;&|(`'"])(?:\S*\/)?ln(?=\s|$)/;
const identAt = (name) => new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`, "g");

// The quote (`'` or `"`) that `index` of `command` is inside, or null. A backslash escapes outside single quotes.
function quoteAt(command, index) {
  let q = null;
  for (let i = 0; i < index; i++) {
    const c = command[i];
    if (q === null) { if (c === "'" || c === '"') q = c; else if (c === "\\") i++; }
    else if (c === q) q = null;
    else if (c === "\\" && q === '"') i++;
  }
  return q;
}
const inQuote = (command, index) => quoteAt(command, index) !== null;

// Does a `$(` or a backtick at `index` open a command substitution inside double quotes? The shell runs what follows;
// an escaped one is literal text.
function substitutesInQuote(command, index) {
  if (!(command[index] === "`" || command.startsWith("$(", index)) || quoteAt(command, index) !== '"') return false;
  let escapes = 0;
  while (command[index - 1 - escapes] === "\\") escapes++;
  return escapes % 2 === 0;
}

// The literal assignments `NAME=VALUE;` that open `command`, as name -> value, for the names assigned exactly once whose
// only use before `uptoIndex` is `$NAME` / `${NAME}` (no read, +=, export, eval, source, `.`). Empty when `uptoIndex`
// is inside a quote. A variable that could mean anything else is not here, and its `$NAME` stays held.
function leadingAssignments(command, uptoIndex) {
  const out = new Map();
  if (inQuote(command, uptoIndex)) return out;
  const counts = new Map();
  const values = new Map();
  let at = 0;
  for (;;) {
    ASSIGN_STMT.lastIndex = at;
    const m = ASSIGN_STMT.exec(command);
    if (!m) break;
    counts.set(m[1], (counts.get(m[1]) || 0) + 1);
    values.set(m[1], m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4]);
    at = ASSIGN_STMT.lastIndex;
  }
  if (at > uptoIndex) return out;
  const rest = command.slice(at, uptoIndex);
  if (/(?<![A-Za-z0-9_.\/-])(?:eval|source)(?![A-Za-z0-9_-])/.test(rest) || /(?:^|[\s;&|(])\.(?=\s|$)/.test(rest)) return out;
  for (const [name, n] of counts) {
    if (n !== 1) continue;
    let ok = true;
    for (const m of rest.matchAll(identAt(name))) {
      const before = rest[m.index - 1];
      const braced = before === "{" && rest[m.index - 2] === "$" && rest[m.index + name.length] === "}";
      if (before !== "$" && !braced) { ok = false; break; }
    }
    if (ok) out.set(name, values.get(name));
  }
  return out;
}

// The words of the command after the rule's match, up to the first unquoted `;`, `|`, `&&` or newline: quote-aware
// (a quoted word with spaces is one word). A word that cannot be resolved here (it holds `$` or a backtick, or a quote
// is left open) is `unsafe`: the caller treats it as outside the worktree (one approval; fails closed).
function bashWords(command, m, assigns = new Map(), { flags = false } = {}) {
  const s = command.slice(m.index + m[0].length);
  const words = [];
  let cur = null;
  let q = null;
  let unsafe = false;
  const push = () => {
    if (cur !== null) words.push({ raw: cur.raw, text: cur.text, unsafe: unsafe || q !== null });
    cur = null; unsafe = false;
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q === null && (c === ";" || c === "|" || c === "\n" || (c === "&" && s[i + 1] === "&"))) break;
    if (q === null && /\s/.test(c)) { push(); continue; }
    if (cur === null) cur = { raw: "", text: "" };
    if (cur.raw === "" && q === null) cur.raw = c;
    if (q === null && (c === "'" || c === '"')) { q = c; continue; }
    if (q !== null && c === q) { q = null; continue; }
    if (c === "\\" && q !== "'" && i + 1 < s.length) { cur.text += s[++i]; continue; }
    if (c === "$" && q !== "'") {
      // a leading literal assignment: only whole `$NAME` or `${NAME}`; anything else stays unsafe
      const v = /^\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*)(?![A-Za-z0-9_]))/.exec(s.slice(i));
      const name = v && (v[1] || v[2]);
      if (name && assigns.has(name)) { cur.text += assigns.get(name); i += v[0].length - 1; continue; }
    }
    if (c === "$" || c === "`") unsafe = true;
    cur.text += c;
  }
  push();
  return words.filter((w) => flags || !w.raw.startsWith("-")).map((w) => {
    let t = w.text;
    if (t === "~" || t.startsWith("~/")) t = path.join(process.env.HOME || "", t.slice(1));
    return { text: t, unsafe: w.unsafe };
  });
}

// The first rule the call matches, or null.
function match(rules, { tool_name, tool_input, cwd }, worktree, allow = []) {
  const input = tool_input || {};
  const base = cwd || worktree;
  // `allow` is the accepted roots or a function giving them: called at most once, and only when an outside check needs them
  let roots = typeof allow === "function" ? null : allow;
  const allowed = () => (roots === null ? (roots = allow()) : roots);
  for (const r of rules) {
    if (!r.tool.test(tool_name)) continue;
    if (tool_name === "Bash") {
      const command = typeof input.command === "string" ? input.command : "";
      const ms = r.outside ? [...command.matchAll(new RegExp(r.pattern.source, r.pattern.flags.replace("g", "") + "g"))] : [r.pattern.exec(command)].filter(Boolean);
      if (ms.length === 0) continue;
      // every match is judged: the call is held when any one is. An `ln` anywhere in the command voids the scratch and
      // allow-path exemption: a symlink it makes is not in the realpath the check sees.
      const exempt = !LN.test(command);
      if (r.outside && !ms.some((m) => bashWords(command, m, leadingAssignments(command, m.index + m[0].length)).some((w) => w.unsafe
        || (isOutside(path.resolve(base, w.text), worktree) && !(exempt && exemptTarget(w.text, base, { shell: true, allow: allowed() })))))) continue;
      return r;
    }
    const p = callPath(input);
    if (p === null) continue;
    const abs = path.resolve(base, p);
    // the path as written, relative to the worktree, and relative to it with every symlink resolved
    if (!r.pattern.test(abs) && !r.pattern.test(path.relative(worktree, abs))
      && !r.pattern.test(path.relative(realpathDeep(worktree), realpathDeep(abs)))) continue;
    if (r.outside && (!isOutside(abs, worktree) || exemptTarget(p, base, { allow: allowed() }))) continue;
    return r;
  }
  return null;
}

function canon(v) {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])]));
  return v;
}
const canonical = (input) => { const { description, ...rest } = input || {}; return JSON.stringify(canon(rest)); };
const callHash = (tool, input) => crypto.createHash("sha256").update(`${tool}\n${canonical(input)}`).digest("hex");

function question(tool, input) {
  const i = input || {};
  const p = callPath(i);
  const what = tool === "Bash" && typeof i.command === "string" ? i.command : p !== null ? p : canonical(i);
  return `${tool}: ${what}`.slice(0, 300);
}

// The main checkout of the worktree's repository, or null.
function repoFor(worktree) {
  try {
    const out = cp.execFileSync("git", ["-C", worktree, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return path.dirname(out);
  } catch { return null; }
}
const configFor = (repo) => { try { return repo ? policy.loadConfig(repo) : {}; } catch { return {}; } };

// An engine job starts no agents (engine-keeps-going Task 19): a flat deny, so no inbox row, no wait and no pass.
const AGENT_DENY = "engine jobs start no agents: the engine reviews your work after this job; do the work yourself and write your report";

// The `agent_denied` event, best effort: without an engine database there is none (and none is made), and a failure to
// write it never undoes the deny.
function noteAgentDenied(handle, fields, env, now) {
  let d = handle;
  try {
    if (!d && !env.ENGINE_DIR) return;
    const db = require("./db");
    if (!d) {
      process.env.TC_ENGINE_DIR = env.ENGINE_DIR;
      if (!fs.existsSync(require("./paths").dbPath(env.ENGINE_PROJECT))) return;
      d = db.open(env.ENGINE_PROJECT);
    }
    db.tx(d, () => {
      const job = d.prepare("SELECT spec FROM jobs WHERE id=?").get(env.ENGINE_JOB);
      db.event(d, { spec: job ? job.spec : null, job: env.ENGINE_JOB, kind: "agent_denied", ts: now !== undefined ? now : Date.now() / 1000,
        ...fields });
    });
  } catch (e) {
    process.stderr.write(`engine hold: agent_denied not recorded: ${e.message}\n`);
  } finally {
    if (d && !handle) d.close();
  }
}

// A Bash command that starts `claude` (spec 2026-12-11-engine-jobs-no-agents-gaps): at the start of a simple command
// (after `;`, `&`, `|`, `(`, `$(`, a backtick or a newline), after `VAR=x` assignments, after `env` with its options and
// assignments, as a path ending `/claude`, or as `npx [-y|--yes] @anthropic-ai/claude-code[@version]`.
// An assignment word: its value is a run of quoted strings and other non-space characters.
const ASSIGN_WORD = "[A-Za-z_][A-Za-z0-9_]*=(?:\"[^\"]*\"|'[^']*'|[^\\s\"'])*";
const CLAUDE_START = new RegExp(`(?:^|[;&|(\\n\`]|\\$\\()\\s*(?:${ASSIGN_WORD}\\s+)*`
  + `(?:(?:\\S*/)?env(?:\\s+(?:-[A-Za-z]*[uCS]\\s+\\S+|-[A-Za-z-]+(?:=\\S*)?|${ASSIGN_WORD}))*\\s+)?`
  + "(?:(?:\\S*/)?claude|npx(?:\\s+(?:-y|--yes))*\\s+@anthropic-ai/claude-code(?:@\\S+)?)(?=\\s|$|[;&|)])", "g");
const CLAUDE_PASS = new Set(["--version", "-v", "--help"]);

// Does the Bash command start `claude`? Every start is judged; one that is `claude --version`, `-v` or `--help` alone
// passes. A start inside a quote is literal text, not a start, unless a `$(` or backtick inside double quotes opens it
// (`sh -c "claude …"` is out of scope: not a sandbox).
function startsClaude(command) {
  if (typeof command !== "string") return false;
  // each search resumes one character after the last match began, not where it ended: a quoted assignment value can
  // hold a substitution that starts `claude` too
  const re = new RegExp(CLAUDE_START);
  for (let m; (m = re.exec(command)); re.lastIndex = m.index + 1) {
    const end = m.index + m[0].length;
    if (inQuote(command, end) && !substitutesInQuote(command, m.index)) continue;
    const words = bashWords(command, m, leadingAssignments(command, end), { flags: true });
    if (words.length === 1 && !words[0].unsafe && CLAUDE_PASS.has(words[0].text)) continue;
    return true;
  }
  return false;
}

// `handle` is an open database or null (then it is opened here, from env: after a rule matched, or for an agent deny).
function decide(handle, hookInput, env, now) {
  if (!env.ENGINE_JOB) return { decision: "none" };
  const toolName = hookInput && hookInput.tool_name;
  const toolInput = (hookInput && hookInput.tool_input) || {};
  if (toolName === "Agent" || toolName === "Workflow") {
    noteAgentDenied(handle, toolName === "Agent"
      ? { via: "Agent", name: toolInput.name ?? null, subagent_type: toolInput.subagent_type ?? null }
      : { via: "Workflow" }, env, now);
    return { decision: "deny", reason: AGENT_DENY };
  }
  if (toolName === "Bash" && startsClaude(toolInput.command)) {
    noteAgentDenied(handle, { via: "bash", command: toolInput.command }, env, now);
    return { decision: "deny", reason: AGENT_DENY };
  }
  const worktree = env.ENGINE_WORKTREE || (hookInput && hookInput.cwd) || process.cwd();
  const repo = repoFor(worktree);
  const config = configFor(repo);
  let rules;
  try { rules = rulesFor(config, repo); } catch (e) {
    // a bad config rule must not switch the defaults or the protected set off, and an unreadable protected set not the defaults
    process.stderr.write(`engine hold: ${e.message}; using the default holds\n`);
    try { rules = rulesFor({ holds: [] }, repo); } catch { rules = rulesFor({ holds: [] }); }
  }
  const rule = match(rules, hookInput, worktree, () => allowRoots(config, repo, worktree));
  if (!rule) return { decision: "none" };
  // fail closed: a held call cannot be recorded without the engine dir
  if (!env.ENGINE_DIR) return { decision: "deny", reason: `engine hold: ENGINE_DIR not set for job ${env.ENGINE_JOB}` };
  let d = handle;
  try {
    const t = now !== undefined ? now : Date.now() / 1000;
    const db = require("./db");
    if (!d) {
      process.env.TC_ENGINE_DIR = env.ENGINE_DIR;
      d = db.open(env.ENGINE_PROJECT);
    }
    const tool = hookInput.tool_name;
    const hash = callHash(tool, hookInput.tool_input);
    // the file a write tool targets, with every symlink resolved: what a file pass is made for and found by
    const written = tool === "Bash" ? null : callPath(hookInput.tool_input);
    const target = written === null ? null : realpathDeep(path.resolve(hookInput.cwd || worktree, written));
    return db.tx(d, () => {
      const job = d.prepare("SELECT spec FROM jobs WHERE id=?").get(env.ENGINE_JOB);
      const spec = job ? job.spec : null;
      // A file pass (a row whose tool is not Bash and whose path is set) allows every call of its spec on its file under
      // its rule until it expires. It never covers another path, rule or spec, nor a Bash call.
      const filePass = spec === null || target === null ? undefined : d.prepare(
        "SELECT * FROM holds WHERE spec=? AND tool<>'Bash' AND path IS NOT NULL AND rule=? AND path=? AND expires_at>? ORDER BY created_at LIMIT 1")
        .get(spec, rule.id, target, t);
      if (filePass) {
        db.event(d, { spec, job: env.ENGINE_JOB, kind: "hold_pass_used", ts: t, hold: filePass.hold_id, rule: rule.id, path: target, call_hash: hash });
        return { decision: "allow", hold_id: filePass.hold_id };
      }
      // Any other pass (a Bash one, or a file row from before passes had a path) is its exact call, used once.
      const pass = spec === null ? undefined : d.prepare(
        "SELECT * FROM holds WHERE call_hash=? AND spec=? AND used_at IS NULL AND expires_at>? AND (tool='Bash' OR path IS NULL) ORDER BY created_at LIMIT 1")
        .get(hash, spec, t);
      if (pass) {
        const row = db.put(d, "holds", { ...pass, used_at: t });
        db.event(d, { spec, job: env.ENGINE_JOB, kind: "hold_pass_used", ts: t, rows: [{ table: "holds", row }] });
        return { decision: "allow", hold_id: pass.hold_id };
      }
      const hold_id = crypto.randomUUID();
      require("./inbox").insert(d, { source: "approval", source_id: hold_id, spec, job: env.ENGINE_JOB, kind: "hold",
        payload: { hold_id, tool, input: hookInput.tool_input, call_hash: hash, rule: rule.id, session_id: hookInput.session_id, cwd: hookInput.cwd,
          ...(target === null ? {} : { path: target }) } }, t);
      return { decision: "deny", hold_id,
        reason: `held for approval ${hold_id}: report status blocked with the concern "awaiting approval ${hold_id}", then stop` };
    });
  } catch (e) {
    e.matched = true;
    throw e;
  } finally {
    if (d && !handle) d.close();
  }
}

module.exports = { DEFAULT_HOLDS, rulesFor, match, leadingAssignments, isScratch, exemptTarget, allowRoots, callHash, question, startsClaude, decide, AGENT_DENY };
