"use strict";
// The desk's second step (desk spec §2 step 2): one short model call with a fresh context reads a message no command
// matched. The mechanical tier's model (docs/superpowers/model-routing.json), a prompt of at most 4K tokens (the message,
// the action schema and a compact state summary), at most 1K output tokens. The reply must be JSON {action, args, reply}
// and pass schema.validate; an invalid reply is retried once and a second failure becomes `lead <the message>`.
const cp = require("node:child_process");
const inbox = require("../engine/inbox");
const { resolveSpec } = require("./match");
const { ACTIONS, validate } = require("./schema");

const PROMPT_MAX = 16000; // characters, about 4K tokens
const OUTPUT_MAX = 1000; // tokens
const TIMEOUT_MS = 90000;
const COULD_NOT = "couldn't read that; try a command or `lead <ask>`";
// the same scrub as board/dream.py SCRUB: the call must not attach to the engine's own Claude session or tmux pane
const SCRUB = ["CLAUDECODE", "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_SSE_PORT", "CLAUDE_CODE_MESSAGING_SOCKET", "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_CODE_CHILD_SESSION", "TMUX", "TMUX_PANE"];

const ARGS_DOC = {
  status: "{}", queue: "{}", events: '{"spec": "<id>"}', why: '{"spec": "<id>"}', say: '{"specs": ["<ids your reply used>"]}',
  answer: '{"spec": "<id>", "option": "<one of its options>"}', pause: "{}", resume: "{}", skip: '{"spec": "<id>"}',
  reorder: '{"spec": "<id>", "position": <1-based integer>}', enqueue: '{"spec": "docs/superpowers/specs/<file>.md"}',
  idea: '{"text": "<the idea>"}', lead: '{"ask": "<the request, in the user\'s words>"}',
};

// The compact state the model may answer from: specs, open questions, pause, the on-demand lead. At most ~10K characters.
function summary(db) {
  const cut = (s, n) => String(s === null || s === undefined ? "" : s).slice(0, n);
  const s = {
    paused: (db.prepare("SELECT value FROM desk_state WHERE key='paused'").get() || {}).value === "1",
    specs: db.prepare("SELECT id, state, outcome, runner FROM specs ORDER BY position, created_at LIMIT 40").all().map((r) => ({ id: r.id, state: r.state, outcome: cut(r.outcome, 120), runner: r.runner })),
    waiting: db.prepare("SELECT spec, question, options FROM waits WHERE answered_at IS NULL ORDER BY asked_at LIMIT 10").all().map((w) => ({ spec: w.spec, question: cut(w.question, 300), options: w.options })),
    lead: (db.prepare("SELECT ask, state FROM lead_asks WHERE state IN ('queued','starting','running','wrapping') ORDER BY created_at LIMIT 1").get()) || null,
  };
  const text = JSON.stringify(s);
  return text.length > 10000 ? text.slice(0, 10000) : text;
}

function prompt(message, state) {
  const acts = Object.keys(ACTIONS).map((a) => `- ${a} ${ARGS_DOC[a]}`).join("\n");
  const p = [
    "You read one Discord message for a build engine's front desk. Answer with ONE JSON object and nothing else:",
    '{"action": "<name>", "args": {...}, "reply": "<a short answer for the user, at most 600 characters>"}',
    "Actions and their args:", acts,
    "Use say for a question about the state below, answered from that state only; list in specs the spec ids you used.",
    "Use lead for anything that needs judgment: design, planning, writing or changing a spec, debugging, a decision.",
    "Copy spec ids exactly from the state. Never name an action that is not listed.",
    "State:", state, "Message:", String(message).slice(0, 2000),
  ].join("\n");
  return p.slice(0, PROMPT_MAX);
}

// The model's text -> an object, or null. A ```json fence around it is allowed.
function parseReply(text) {
  const t = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { const o = JSON.parse(t); return o && typeof o === "object" ? o : null; } catch (_) { return null; }
}

// The real call: claude -p as board/improve_pick.py runs it (no tools, no MCP, no session left behind, JSON output).
// -> {text, tokens: {input, output}} | {error}
function realModel({ model, spawn = cp.spawnSync, bin = process.env.TC_DESK_CLAUDE || "claude" }) {
  return {
    call(input) {
      const argv = ["-p", "--model", model, "--effort", "low", "--restricted", "--tools", "", "--permission-mode", "dontAsk",
        "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence", "--output-format", "json"];
      const env = { ...process.env };
      for (const k of SCRUB) delete env[k];
      const r = spawn(bin, argv, { input, env, encoding: "utf8", timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 });
      if (r.error) return { error: `model error: ${String(r.error.code || r.error.message).slice(0, 80)}` };
      if (r.status !== 0) return { error: `model exit ${r.status}` };
      let res = null;
      for (const cand of [r.stdout, ...String(r.stdout || "").trim().split("\n").reverse()]) {
        try { res = JSON.parse(cand); break; } catch (_) { /* next */ }
      }
      if (!res || res.is_error !== false || typeof res.result !== "string") return { error: "model error" };
      const u = res.usage && typeof res.usage === "object" ? res.usage : {};
      const out = Number.isInteger(u.output_tokens) ? u.output_tokens : null;
      if (out === null || out > OUTPUT_MAX) return { error: "output tokens over limit" };
      return { text: res.result, tokens: { input: Number(u.input_tokens) || 0, output: out } };
    },
  };
}

// After the drain: each pending reading, oldest first. The model call runs outside any transaction; its result, its
// `desk` event (with the tokens) and the card it leads to are one transaction. respond is index.js's.
async function pending(dctx, respond) {
  const { db, now, emit } = dctx;
  const ids = db.prepare("SELECT id FROM specs").all().map((r) => r.id);
  const options = (spec) => { const w = db.prepare("SELECT options FROM waits WHERE spec=? AND answered_at IS NULL ORDER BY asked_at DESC LIMIT 1").get(spec); return w ? String(w.options).split("|") : null; };
  for (const r of db.prepare("SELECT * FROM desk_reads WHERE state='pending' ORDER BY id").all()) {
    const input = prompt(r.text, summary(db));
    const tokens = [];
    let ok = null;
    let err = null;
    let late = false;
    // a reply to a question card read as an answer ("yes, approve") answers that card's own wait, never one asked since:
    // index.js's check for an exact option word (desk spec §5, §6). Seen before validate, which knows only open waits.
    const card = r.reply_card ? db.prepare("SELECT * FROM desk_cards WHERE id=? AND type='question'").get(r.reply_card) || null : null;
    const stale = (o) => {
      if (!card || !o || o.action !== "answer" || !o.args) return false;
      if (o.args.spec !== card.spec && resolveSpec(o.args.spec, ids) !== card.spec) return false;
      const w = inbox.openWaitFor(db, card.spec);
      return !w || w.id !== card.wait;
    };
    for (let n = 0; n < 2 && !ok; n++) {
      const c = dctx.model.call(input);
      if (c.error) { err = c.error; break; }
      tokens.push(c.tokens);
      const o = parseReply(c.text);
      if (stale(o)) { late = true; err = "state changed"; break; }
      const v = validate(o, { specs: ids, options });
      if (v.error) err = `schema: ${v.error}`; else ok = v;
    }
    dctx.atomic(() => {
      const cur = db.prepare("SELECT * FROM desk_reads WHERE id=?").get(r.id);
      if (!cur || cur.state !== "pending") return;
      const result = ok ? { action: ok.action, args: ok.args } : { error: err };
      emit("desk", { step: "reading", row: r.id, action: ok ? ok.action : null, args: ok ? ok.args : null, error: ok ? null : err, tokens,
        rows: [["desk_reads", { ...cur, state: "done", tries: tokens.length, result: JSON.stringify(result), updated_at: now() }]] });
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

module.exports = { summary, prompt, parseReply, realModel, pending, wire, COULD_NOT, PROMPT_MAX, OUTPUT_MAX, SCRUB };
