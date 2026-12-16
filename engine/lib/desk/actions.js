"use strict";
// The desk's actions (desk spec §3): read-only texts, the state key a Confirm card is checked against, the confirm
// summary, and `run`, which applies a confirmed action. Everything here runs inside the caller's transaction (the
// drain's, or dctx.atomic): it writes through dctx.emit and inbox inserts only, never tx() or inbox.openWait/answerWait.
const cp = require("node:child_process");
const crypto = require("node:crypto");
const paths = require("../engine/paths");
const inbox = require("../engine/inbox");
const queue = require("../engine/queue");
const pause = require("../engine/pause");
const { loadConfig, integrationRefusal } = require("../engine/policy");
const { NEVER_REPLY } = require("./schema");

const SKIPPED = "failed — skipped by the user";
const OUTCOME_MAX = 120; // one spec's outcome in the status card
const DONE_SHOWN = 5; // done specs listed in the status card, the newest ones; the rest are a count
const slug = (id) => (String(id).startsWith("lead:") ? "on-demand lead" : paths.specSlug(id));
const min = (s) => Math.max(0, Math.round(s / 60));
const parse = (s) => { if (s && typeof s === "object") return s; try { return JSON.parse(s); } catch (_) { return null; } };
// The lead line for a lead at work on a spec the user closed (a skip here, `engine drop` in core.js). what: what happened
const stopLine = (what) => `${what} Stop its work, keep its branch, do not merge or push.`;

const paused = (db) => pause.active(db, Date.now() / 1000).length > 0;
const activeAsk = (db) => db.prepare("SELECT * FROM lead_asks WHERE state IN ('starting','running','wrapping') ORDER BY created_at LIMIT 1").get() || null;
// Whether a stop line reaches the lead it is for: the board types it into window claude, so not while an on-demand
// lead for another spec holds that window. A resident lead (no lead_asks row) gets it.
const stopLineDue = (db, specId) => { const a = activeAsk(db); return !a || a.spec === specId; };

// Whether a skip comes too late: the spec's merge is on the target (or its PR is merged, or GitLab's auto-merge is set)
// and its integrate run goes on to the post-merge tests or the pull (queue-fixes D10). Skipped then, an untested merge
// would be called skipped, so the run finishes; a red result afterwards (`integrated`, tests_red) can be skipped, and
// that reverts the merge. Only the latest result counts: an earlier run's (red before the merge, then run again) says
// nothing about this merge.
const mergedAlready = (db, s) => {
  if (s.state !== "integrating") return false;
  if (!db.prepare("SELECT 1 FROM steps WHERE spec=? AND kind IN ('merge','pr_merge','mr_automerge') AND state='done' LIMIT 1").get(s.id)) return false;
  const last = db.prepare("SELECT json_extract(detail, '$.outcome') AS outcome FROM events WHERE spec=? AND kind='integrated' ORDER BY seq DESC LIMIT 1").get(s.id);
  return !last || last.outcome !== "tests_red";
};
const tooLate = (id) => `${slug(id)} has merged already; it finishes on its own`;

const clip = (s) => (s.length > OUTCOME_MAX ? `${s.slice(0, OUTCOME_MAX - 1)}…` : s);

// What is going on comes first: the card is cut at its end (cards.js), and the list of specs only grows.
function statusText(db, now = Date.now() / 1000, config = {}) {
  const specs = db.prepare("SELECT * FROM specs ORDER BY position, created_at").all();
  const out = [...pause.describe(db, now, config), `${specs.length} spec${specs.length === 1 ? "" : "s"}`];
  const job = db.prepare("SELECT * FROM jobs WHERE state='running' ORDER BY rowid LIMIT 1").get();
  if (job) out.push(`running: ${job.id}${job.window ? ` (${job.window})` : ""}`);
  const next = db.prepare("SELECT id FROM specs WHERE state='queued' ORDER BY position, created_at LIMIT 1").get();
  out.push(`next: ${next ? slug(next.id) : "-"}`);
  const ask = activeAsk(db);
  if (ask) out.push(`on-demand lead: ${ask.state}: ${ask.ask.slice(0, 80)}`);
  const held = (s) => { const g = queue.graceOf(db, s); return g ? `, ${queue.graceText(g, now)}` : ""; };
  const line = (s) => `${slug(s.id)}  ${s.state}${held(s)}  ${clip(String(s.outcome || "-"))}`;
  const ended = specs.filter((s) => s.state === "done").sort((a, b) => b.updated_at - a.updated_at || b.position - a.position);
  out.push(...specs.filter((s) => s.state !== "done").map(line), ...ended.slice(0, DONE_SHOWN).map(line));
  if (ended.length > DONE_SHOWN) out.push(`… and ${ended.length - DONE_SHOWN} more done`);
  return out.join("\n");
}

function queueText(db) {
  const q = db.prepare("SELECT id FROM specs WHERE state='queued' ORDER BY position, created_at").all();
  return q.length ? q.map((s, i) => `${i + 1}. ${slug(s.id)}`).join("\n") : "nothing queued";
}

function eventsText(db, spec) {
  const { eventLine } = require("../engine/cli");
  const rows = db.prepare("SELECT * FROM events WHERE spec=? ORDER BY seq DESC LIMIT 10").all(spec).reverse();
  return rows.length ? `${slug(spec)}:\n${rows.map(eventLine).join("\n")}` : `no events for ${slug(spec)}`;
}

function whyText(db, spec, now) {
  const w = inbox.openWaitFor(db, spec);
  if (!w) return `nothing is waiting for ${slug(spec)}`;
  return `${slug(spec)} waits ${min(now - w.asked_at)} min: ${w.question}\noptions: ${w.options}`;
}

function readText(db, action, args, now, config) {
  if (action === "status") return statusText(db, now, config);
  if (action === "queue") return queueText(db);
  if (action === "events") return eventsText(db, args.spec);
  if (action === "why") return whyText(db, args.spec, now);
  throw new Error(`not a read action: ${action}`);
}

// What a Confirm card is checked against at the tap: a spec that moved or a wait already answered changes it.
function stateKey(db, action, args) {
  if (action === "pause" || action === "resume" || action === "threshold") {
    return db.prepare("SELECT key, value FROM desk_state WHERE key IN ('paused','pause_until') OR key LIKE 'usage_pause:%' OR key LIKE 'threshold:%' ORDER BY key").all()
      .map((r) => `${r.key}=${r.value}`).join(",");
  }
  if (action === "lead" || action === "idea") return "";
  if (action === "enqueue") return db.prepare("SELECT 1 FROM specs WHERE id=?").get(args.spec) ? "have" : "new";
  const s = db.prepare("SELECT state, position FROM specs WHERE id=?").get(args.spec);
  const w = inbox.openWaitFor(db, args.spec);
  return `${s ? `${s.state}|${s.position}` : "-"}|${w ? w.id : "-"}`;
}

// db: lets an answer carrying a hold tag show the hold's question (the Confirm card of a destructive git hold)
function summary(action, args, db) {
  switch (action) {
    case "answer": {
      const w = args.hold && db ? inbox.answerableWait(db, args.spec) : null;
      return w ? `${args.option} ${slug(args.spec)}: ${w.question}` : `answer ${slug(args.spec)}: ${args.option}`;
    }
    case "pause": return `pause${args.until ? ` until ${args.until}` : args.for ? ` for ${args.for}` : ""}: no new job starts; a running job finishes`;
    case "threshold": return `pause at ${args.at === "off" ? "off" : `${args.at}%`} (${args.window} usage): the running job finishes first`;
    case "resume": return "resume dispatch";
    case "skip": return `skip ${slug(args.spec)}: it ends ${SKIPPED}; its branch is kept`;
    case "reorder": return `move ${slug(args.spec)} to position ${args.position}`;
    case "enqueue": return `add ${args.spec} to the queue`;
    case "idea": return `file the idea: ${args.text}`;
    case "lead": return `start an on-demand lead: ${args.ask}`;
    default: return action;
  }
}

function enqueueCheck(repo, spec) {
  const file = spec.split("#")[0];
  const g = (args) => cp.spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", timeout: 30000 });
  if (g(["cat-file", "-e", `main:${file}`]).status !== 0) return `${file} is not committed on main`;
  const head = (g(["show", `main:${file}`]).stdout || "").split("\n").slice(0, 15).join("\n");
  if (!/\bStatus:\s*approved\b/i.test(head)) return `${file} is not approved (its header has no Status: approved)`;
  return null;
}

// The full sha256 binding a hold card to its wait and the call it was parked for: "<wait id>\n<call_hash>", where call_hash is
// the `stored.call_hash` of the park's `awaiting_you` event. A card's button carries its first 12 hex digits. null: not a hold wait.
function holdHash(db, w) {
  if (!w || !String(w.step || "").startsWith("core:hold:")) return null;
  const ev = db.prepare("SELECT detail FROM events WHERE spec=? AND kind='awaiting_you' AND json_extract(detail, '$.step')=? ORDER BY seq DESC LIMIT 1").get(w.spec, w.step);
  const stored = (ev && (parse(ev.detail) || {}).stored) || {};
  return crypto.createHash("sha256").update(`${w.id}\n${stored.call_hash === undefined || stored.call_hash === null ? "" : stored.call_hash}`).digest("hex");
}
// The rule id of the call a hold wait was parked for (the park's `stored.rule`), or null.
function holdRule(db, w) {
  if (!w || !String(w.step || "").startsWith("core:hold:")) return null;
  const ev = db.prepare("SELECT detail FROM events WHERE spec=? AND kind='awaiting_you' AND json_extract(detail, '$.step')=? ORDER BY seq DESC LIMIT 1").get(w.spec, w.step);
  const stored = (ev && (parse(ev.detail) || {}).stored) || {};
  return stored.rule === undefined ? null : stored.rule;
}
const holdTag = (db, w) => { const h = holdHash(db, w); return h && h.slice(0, 12); };

// Applies a confirmed (or tapped) action. dctx: {db, now, emit, repo, tmuxCtl, env, effects, lead}; src: the source inbox
// row's payload ({message_id}) or null. -> {text, react?, react_to?}
function run(dctx, action, args, src) {
  const { db, now, emit } = dctx;
  const t = now();
  if (action === "answer") {
    const w = inbox.answerableWait(db, args.spec);
    if (!w) return { text: "state changed; ask again" };
    // an approval hold is answered only by a hold button whose tag is this wait's own (desk index onTap), never by text
    if (String(w.step || "").startsWith("core:hold:") && !(args.hold && args.hold === holdTag(db, w))) return { text: NEVER_REPLY };
    if (String(args.spec).startsWith("lead:")) return { text: require("./lead").answer(dctx, w, args.option, null) };
    const r = inbox.signal(db, args.spec, args.option, "from Discord", t);
    return { ok: r.rc === 0, text: r.rc === 0 ? `answered ${slug(args.spec)}: ${args.option}` : r.msg };
  }
  if (action === "pause") {
    const when = args.until || args.for;
    const until = when ? pause.parseWhen(when, t) : null;
    if (when && until === null) return { text: "not a time" };
    return { text: pause.pauseNow(emit, db, t, until) };
  }
  if (action === "resume") return { text: pause.resumeNow(emit, db, t) };
  if (action === "threshold") return { text: pause.setThreshold(emit, t, args.window, args.at) };
  if (action === "skip") {
    const s = db.prepare("SELECT * FROM specs WHERE id=?").get(args.spec);
    if (!s || s.state === "done") return { text: `${slug(args.spec)} is already done` };
    if (mergedAlready(db, s)) return { text: tooLate(s.id) };
    if (s.state === "queued" || s.runner === "lead") { // nothing of the engine's runs for it: it ends here
      const rows = [["specs", { ...s, state: "done", outcome: SKIPPED, updated_at: t }]];
      const w = inbox.openWaitFor(db, s.id);
      if (w) rows.push(["waits", { ...w, answered_at: t, answer: "closed", note: "skipped by the user" }]);
      emit("fail_spec", { spec: s.id, rows, outcome: SKIPPED, by: "desk", text: SKIPPED });
      // a lead at work on it only learns of the skip from a lead line: nothing else of the engine's would stop it
      if (s.runner === "lead" && s.state === "running" && stopLineDue(db, s.id)) {
        emit("desk", { step: "action", action, spec: s.id,
          lead_line: stopLine(`[Desk] skip: ${s.id} was skipped from Discord; it ended ${SKIPPED}.`) });
      }
    } else { // the tick ends it through the core's own path (finalize, its job's window closed), after this transaction
      emit("desk", { step: "action", action, spec: s.id, rows: [["desk_state", { key: `skip:${s.id}`, value: SKIPPED, updated_at: t }]] });
    }
    return { text: `skipping ${slug(args.spec)}` };
  }
  if (action === "reorder") {
    const q = db.prepare("SELECT * FROM specs WHERE state='queued' ORDER BY position, created_at").all();
    const i = q.findIndex((s) => s.id === args.spec);
    if (i < 0) return { text: "only a pending spec moves" };
    const slots = q.map((s) => s.position).sort((a, b) => a - b);
    const order = q.filter((s) => s.id !== args.spec);
    order.splice(Math.min(args.position, q.length) - 1, 0, q[i]);
    const rows = order.map((s, k) => ["specs", { ...s, position: slots[k], updated_at: t }]).filter(([, r], k) => r.position !== order[k].position || r.id === args.spec);
    emit("desk", { step: "action", action, spec: args.spec, rows, position: args.position });
    return { text: `moved ${slug(args.spec)} to ${Math.min(args.position, q.length)}` };
  }
  if (action === "enqueue") {
    if (db.prepare("SELECT 1 FROM specs WHERE id=?").get(args.spec)) return { text: `${slug(args.spec)} is already in the queue` };
    const why = enqueueCheck(dctx.repo, args.spec);
    if (why) return { text: why };
    // the current batch's stored defaults: the newest enqueue row names it; else a desk batch with integration keep
    const newest = db.prepare("SELECT payload FROM inbox WHERE kind='enqueue' ORDER BY id DESC LIMIT 1").get();
    const p = (newest && parse(newest.payload)) || {};
    const batch = p.batch || `desk-${new Date(t * 1000).toISOString().slice(0, 10)}`;
    const integration = p.integration || "keep";
    const refusal = integrationRefusal(loadConfig(dctx.repo), integration); // a lead-run spec has no later check
    if (refusal) return { text: refusal };
    // runner lead: the on-demand lead picks the worktree; the engine never runs a spec from the main checkout
    queue.enqueue(db, args.spec, { runner: "lead", integration, push: p.push || integration === "mr" ? 1 : 0, batch, gate: null,
      worktree: null, branch: null, plan: null, reason: "enqueued from Discord: the on-demand lead runs it" }, t);
    return { text: `queued ${slug(args.spec)} for the on-demand lead (batch ${batch})` };
  }
  if (action === "idea") {
    // `tmux-ctl idea` takes a text that is exactly --done as its flag and files nothing: never "idea filed" for it
    if (args.text === "--done") return { text: "not filed: tmux-ctl reads --done as its own flag; write the idea in words" };
    dctx.effects.push(async () => { cp.spawnSync(dctx.tmuxCtl, ["idea", args.text], { env: dctx.env, encoding: "utf8", timeout: 30000 }); });
    return { text: "idea filed", react: "💡", react_to: src && src.message_id ? String(src.message_id) : null };
  }
  if (action === "lead") return { text: require("./lead").request(dctx, args.ask, null, "typed") };
  throw new Error(`not a change action: ${action}`);
}

module.exports = { SKIPPED, stopLine, stopLineDue, mergedAlready, tooLate, paused, activeAsk, readText, statusText, stateKey, summary, run, enqueueCheck, holdHash, holdTag, holdRule };
