"use strict";
// The desk's second step (desk spec §2 step 2): one short model call with a fresh context reads a message no command
// matched. The mechanical tier's model (docs/superpowers/model-routing.json), a prompt of at most 4K tokens (the message,
// the action schema and a compact state summary), at most 1K output tokens besides its thinking (4K with it). The reply
// must be JSON {action, args, reply} and pass schema.validate; an invalid reply is retried once and a second failure
// becomes `lead <the message>`.
const cp = require("node:child_process");
const os = require("node:os");
const inbox = require("../engine/inbox");
const { ACTIONS, validate } = require("./schema");

const PROMPT_MAX = 16000; // characters, about 4K tokens
const SUMMARY_MAX = 10000; // characters of state in the prompt
const OUTPUT_MAX = 1000; // output tokens without the thinking ones (usage.output_tokens_details.thinking_tokens)
const OUTPUT_CEIL = 4000; // all output tokens, thinking included
const TIMEOUT_MS = 90000;
const COULD_NOT = "couldn't read that; try a command or `lead <ask>`";
// the same scrub as board/dream.py SCRUB: the call must not attach to the engine's own Claude session or tmux pane
const SCRUB = ["CLAUDECODE", "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_SSE_PORT", "CLAUDE_CODE_MESSAGING_SOCKET", "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_CODE_CHILD_SESSION", "TMUX", "TMUX_PANE"];

const ARGS_DOC = {
  status: "{}", queue: "{}", events: '{"spec": "<id>"}', why: '{"spec": "<id>"}', say: '{"specs": ["<ids your reply used>"]}',
  answer: '{"spec": "<id>", "option": "<one of its options>"}', pause: "{}", resume: "{}", threshold: '{"at": <1-100 or "off">, "window": "weekly"|"5h"}', skip: '{"spec": "<id>"}',
  reorder: '{"spec": "<id>", "position": <1-based integer>}', enqueue: '{"spec": "docs/superpowers/specs/<file>.md"}',
  idea: '{"text": "<the idea>"}', lead: '{"ask": "<the request, in the user\'s words>"}',
};

// The compact state the model may answer from: pause, open questions, the on-demand lead, then at most 40 specs: every
// spec not done in queue order, then the newest done ones. At most SUMMARY_MAX characters, always whole JSON: entries
// are dropped from the end of the specs (then of the questions), never cut through.
function summary(db) {
  const cut = (s, n) => String(s === null || s === undefined ? "" : s).slice(0, n);
  const cols = "SELECT id, state, outcome, runner FROM specs";
  const live = db.prepare(`${cols} WHERE state IS NOT 'done' ORDER BY position, created_at LIMIT 40`).all();
  const done = db.prepare(`${cols} WHERE state='done' ORDER BY updated_at DESC, position DESC LIMIT ?`).all(40 - live.length);
  const lead = db.prepare("SELECT ask, state FROM lead_asks WHERE state IN ('queued','starting','running','wrapping') ORDER BY created_at LIMIT 1").get();
  const s = {
    paused: (db.prepare("SELECT value FROM desk_state WHERE key='paused'").get() || {}).value === "1",
    waiting: db.prepare("SELECT spec, question, options FROM waits WHERE answered_at IS NULL ORDER BY asked_at LIMIT 10").all()
      .map((w) => ({ spec: w.spec, question: cut(w.question, 300), options: cut(w.options, 300) })),
    lead: lead ? { ask: cut(lead.ask, 300), state: lead.state } : null,
    specs: [...live, ...done].map((r) => ({ id: r.id, state: r.state, outcome: cut(r.outcome, 120), runner: r.runner })),
  };
  let text = JSON.stringify(s);
  while (text.length > SUMMARY_MAX && (s.specs.length || s.waiting.length)) {
    (s.specs.length ? s.specs : s.waiting).pop();
    text = JSON.stringify(s);
  }
  return text;
}

// replied: {spec, question} of the question card the message replies to, or undefined
function prompt(message, state, replied) {
  const acts = Object.keys(ACTIONS).map((a) => `- ${a} ${ARGS_DOC[a]}`).join("\n");
  const p = [
    "You read one Discord message for a build engine's front desk. Answer with ONE JSON object and nothing else:",
    '{"action": "<name>", "args": {...}, "reply": "<a short answer for the user, at most 600 characters>"}',
    "Actions and their args:", acts,
    "Use say for a question about the state below, answered from that state only; list in specs the spec ids you used.",
    "Use lead for anything that needs judgment: design, planning, writing or changing a spec, debugging, a decision.",
    "Copy spec ids exactly from the state. Never name an action that is not listed.",
    "State:", state,
    ...(replied ? [`The message replies to the question card of spec ${replied.spec}, which asked: ${String(replied.question).replace(/\s+/g, " ").slice(0, 300)}`] : []),
    "Message:", String(message).slice(0, 2000),
  ].join("\n");
  return p.slice(0, PROMPT_MAX);
}

// The model's text -> an object, or null. A ```json fence around it is allowed.
function parseReply(text) {
  const t = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { const o = JSON.parse(t); return o && typeof o === "object" ? o : null; } catch (_) { return null; }
}

// The real call: claude -p as board/improve_pick.py runs it (no tools, no MCP, no session left behind, JSON output).
// -> {text, tokens: {input, output}} | {error, tokens?}: a call over the limit was still made, so it has its tokens.
// input is all the call read: the CLI reports what it wrote to or read from the cache apart from input_tokens.
function realModel({ model, spawn = cp.spawnSync, bin = process.env.TC_DESK_CLAUDE || "claude" }) {
  return {
    call(input) {
      const argv = ["-p", "--model", model, "--effort", "low", "--restricted", "--tools", "", "--permission-mode", "dontAsk",
        "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence", "--output-format", "json"];
      const env = { ...process.env };
      for (const k of SCRUB) delete env[k];
      // from the temp directory: the CLI adds its cwd's git status to the context, and this one is to hold ours alone
      const r = spawn(bin, argv, { input, env, cwd: os.tmpdir(), encoding: "utf8", timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 });
      if (r.error) return { error: `model error: ${String(r.error.code || r.error.message).slice(0, 80)}` };
      if (r.status !== 0) return { error: `model exit ${r.status}` };
      let res = null;
      for (const cand of [r.stdout, ...String(r.stdout || "").trim().split("\n").reverse()]) {
        try { res = JSON.parse(cand); break; } catch (_) { /* next */ }
      }
      if (!res || res.is_error !== false || typeof res.result !== "string") return { error: "model error" };
      const u = res.usage && typeof res.usage === "object" ? res.usage : {};
      const out = Number.isInteger(u.output_tokens) ? u.output_tokens : null;
      if (out === null) return { error: "output tokens over limit" };
      const taken = ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"].reduce((n, k) => n + (Number(u[k]) || 0), 0);
      const tokens = { input: taken, output: out };
      const thinking = Number((u.output_tokens_details || {}).thinking_tokens) || 0; // none reported: all of it counts
      if (out - thinking > OUTPUT_MAX || out > OUTPUT_CEIL) return { error: "output tokens over limit", tokens };
      return { text: res.result, tokens };
    },
  };
}

// After the drain: each pending reading, oldest first. The model call runs outside any transaction; its result, its
// `desk` event (with the tokens) and the card it leads to are one transaction. respond is index.js's.
async function pending(dctx, respond) {
  const { db, now, emit } = dctx;
  const ids = db.prepare("SELECT id FROM specs").all().map((r) => r.id);
  const options = (spec) => { const w = db.prepare("SELECT options FROM waits WHERE spec=? AND answered_at IS NULL ORDER BY asked_at DESC LIMIT 1").get(spec); return w ? String(w.options).split("|") : null; };
  const leadWaits = db.prepare("SELECT DISTINCT spec FROM waits WHERE answered_at IS NULL AND spec LIKE 'lead:%'").all().map((w) => w.spec);
  for (const r of db.prepare("SELECT * FROM desk_reads WHERE state='pending' ORDER BY id").all()) {
    const card = r.reply_card ? db.prepare("SELECT * FROM desk_cards WHERE id=? AND type='question'").get(r.reply_card) || null : null;
    const asked = card ? db.prepare("SELECT spec, question FROM waits WHERE id=?").get(card.wait) : undefined;
    const input = prompt(r.text, summary(db), asked);
    const tokens = [];
    let ok = null;
    let err = null;
    let late = false;
    let tries = 0;
    // a reply to a question card read as an answer ("yes, approve") answers that card's own wait, never one asked since:
    // index.js's check for an exact option word (desk spec §5, §6). Whatever spec the model names: once that wait is
    // closed, no answer is taken from the reply. Seen before validate, which knows only open waits.
    const stale = (o) => {
      if (!card || !o || o.action !== "answer") return false;
      const w = inbox.openWaitFor(db, card.spec);
      return !w || w.id !== card.wait;
    };
    for (let n = 0; n < 2 && !ok; n++) {
      const c = dctx.model.call(input);
      tries += 1;
      if (c.tokens) tokens.push(c.tokens);
      if (c.error) { err = c.error; break; }
      const o = parseReply(c.text);
      if (stale(o)) { late = true; err = "state changed"; break; }
      // answer and say may also name an open question of the on-demand lead, which is no row of the specs table
      const asks = o && (o.action === "answer" || o.action === "say");
      const v = validate(o, { specs: asks ? [...ids, ...leadWaits] : ids, options });
      if (v.error) err = `schema: ${v.error}`; else ok = v;
    }
    dctx.atomic(() => {
      const cur = db.prepare("SELECT * FROM desk_reads WHERE id=?").get(r.id);
      if (!cur || cur.state !== "pending") return;
      const result = ok ? { action: ok.action, args: ok.args } : { error: err };
      emit("desk", { step: "reading", row: r.id, action: ok ? ok.action : null, args: ok ? ok.args : null, error: ok ? null : err, tokens,
        rows: [["desk_reads", { ...cur, state: "done", tries, result: JSON.stringify(result), updated_at: now() }]] });
      if (ok) respond(dctx, ok, r.id, ok.reply);
      else if (late) require("./index").reply(dctx, "answer", "state changed; ask again", { row: r.id });
      else if (String(err).startsWith("schema:")) respond(dctx, { action: "lead", args: { ask: r.text.slice(0, 2000) } }, r.id); // two bad replies: judgment
      else require("./index").reply(dctx, "reading", COULD_NOT, { row: r.id });
    });
  }
}

// Called by index.context: the default model is the real one, on the mechanical tier's model.
function wire(dctx) {
  if (!dctx.model) dctx.model = realModel({ model: (dctx.routing && dctx.routing.mechanical) || "haiku" });
  dctx.readPending = pending;
}

module.exports = { summary, prompt, parseReply, realModel, pending, wire, COULD_NOT, PROMPT_MAX, OUTPUT_MAX, OUTPUT_CEIL, SCRUB };
