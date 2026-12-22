"use strict";
// The pinned board's sections (S4 d2 spec, "Design"): what needs the user, what is being worked on, what is next and what
// ended since they last wrote. `gather` reads the engine database and the objects given; only the two readers touch files.
// Its result is plain data with no Discord markup. Every time here (events.ts, `now`, `seenAt`, the lead file's `ts` and
// `completed[].ts`) is in epoch seconds, fractions allowed.
const fs = require("node:fs");
const path = require("node:path");
const pause = require("../engine/pause");
const outbox = require("../questions/outbox");
const store = require("../questions/store");
const { isFailure } = require("../engine/integrate");
const { activeAsk, queueText, slug } = require("./actions");

const PLAN_RUN = "Plan & run:"; // board/discord_feed.py _PLAN_RUN
const LEAD_STALE_S = 30; // 3 x the board's 10 s tick
const DONE_SHOWN = 6;
const DAY_S = 86400;

const list = (v) => (Array.isArray(v) ? v : []);
const isRun = (t) => String(t.subject).startsWith(PLAN_RUN);
const num = (id) => (/^[0-9]+$/.test(String(id)) ? Number(id) : null);
const oneLine = (s) => String(s).replace(/\s+/g, " "); // no trim: statusText does not either
// pause.fmt dates only a time a day or more ahead; this one is in the past
const since = (ts, now) => pause.fmt(ts, now - ts >= DAY_S ? ts - DAY_S : now);
const byId = (a, b) => (num(a.id) ?? Infinity) - (num(b.id) ?? Infinity);

// board/discord_feed.py spec_progress: the running spec's own tasks are the ones with a numeric id above the floor that
// are not `Plan & run:`. No floor known: null.
function progress(tasks, floor) {
  if (!Number.isInteger(floor)) return null;
  const own = tasks.filter((t) => !isRun(t) && (num(t.id) ?? 0) > floor);
  return { done: own.filter((t) => t.status === "completed").length, total: own.length };
}

function doingLines(db, now, config, lead, tasks) {
  const out = [];
  const paused = pause.describe(db, now, config).filter((l) => l.startsWith("paused:")); // not the thresholds line
  if (paused.length) out.push(paused.join("; "));
  // the lead's floor belongs to the spec the lead runs, never to one the engine runs
  const counts = lead && progress(tasks, lead.spec_floor);
  // queued is Next's, done is Done's, and an awaiting_you spec's question is in Needs you
  const working = db.prepare("SELECT id, runner, state FROM specs WHERE state NOT IN ('queued','done','awaiting_you') ORDER BY position, created_at").all();
  for (const s of working) {
    const tasksDone = s.state === "running" && s.runner === "lead" && counts;
    out.push(`${slug(s.id)}: ${tasksDone ? `tasks ${counts.done}/${counts.total}` : s.state}`);
  }
  for (const j of db.prepare("SELECT id, window FROM jobs WHERE state='running' ORDER BY rowid").all()) {
    out.push(`job ${j.id}${j.window ? ` (${j.window})` : ""}`);
  }
  const ask = activeAsk(db);
  if (ask) out.push(`on-demand lead: ${ask.state}: ${oneLine(ask.ask).slice(0, 80)}`); // as actions.js statusText words it
  out.push(...tasks.filter((t) => t.status === "in_progress" && !isRun(t)).map((t) => String(t.subject)));
  const mates = list(lead && lead.agents).map((a) => `${a.window} ${a.state === "working" ? "busy" : "idle"}`);
  if (mates.length) out.push(`teammates: ${mates.join(", ")}`);
  return out;
}

const titleKey = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Whether a `Plan & run:` subject names the spec of a `specs` row: by path (and #part), one of them maybe absolute, or by
// title, the words of the spec's slug ("S4 d2 pinned board" for 2026-12-20-s4-d2-pinned-board-design.md).
function inTable(subject, ids) {
  const rest = subject.slice(PLAN_RUN.length);
  const m = /[^\s`'"(]+\.md(#[A-Za-z0-9._-]+)?/.exec(rest);
  if (m) {
    const named = m[0].replace(/^~\//, ""); // a path under home, which the row holds in full
    return ids.some((id) => id === named || id.endsWith(`/${named}`) || named.endsWith(`/${id}`));
  }
  return ids.some((id) => titleKey(slug(id)) === titleKey(rest));
}

const specIds = (db) => db.prepare("SELECT id FROM specs").all().map((s) => s.id);

function nextLines(db, tasks) {
  const out = db.prepare("SELECT 1 FROM specs WHERE state='queued' LIMIT 1").get() ? queueText(db).split("\n") : [];
  const ids = specIds(db);
  const pending = tasks.filter((t) => t.status === "pending");
  out.push(...pending.filter((t) => isRun(t) && !inTable(String(t.subject), ids)).sort(byId).map((t) => String(t.subject)));
  const rest = pending.filter((t) => !isRun(t)).length;
  if (rest) out.push(`+${rest} other pending task${rest === 1 ? "" : "s"}`);
  return out;
}

const word = (outcome) => {
  const o = String(outcome ?? "");
  if (isFailure(o)) return "failed";
  if (/^merged/.test(o)) return "merged";
  if (/^mr /.test(o)) return "MR";
  if (/^kept/.test(o)) return "kept";
  return o.trim().split(/\s+/)[0] || "done";
};

function doneList(db, now, lead, seenAt) {
  const mark = seenAt ?? now - DAY_S;
  const specs = new Map(); // one line per spec, at its latest event
  const rows = db.prepare("SELECT spec, ts, json_extract(detail, '$.outcome') AS outcome FROM events " +
    "WHERE kind IN ('spec_done','fail_spec','spec_dropped') AND spec IN (SELECT id FROM specs WHERE state='done') " +
    "AND ts > ? ORDER BY ts, seq").all(mark); // a resumed spec is no longer done
  for (const r of rows) specs.set(r.spec, { text: `${slug(r.spec)}: ${word(r.outcome)}`, ts: r.ts });
  const ids = specIds(db);
  // a finished `Plan & run:` task of a spec in the table says nothing the spec's own line does not
  const completed = list(lead && lead.completed).filter((c) => c.ts > mark && !(isRun(c) && inTable(String(c.subject), ids)));
  const items = [...specs.values(), ...completed.map((c) => ({ text: `${c.subject}: done`, ts: c.ts }))]
    .sort((a, b) => b.ts - a.ts);
  return { items: items.slice(0, DONE_SHOWN), total: items.length };
}

// -> {needs: open question rows, doing: [line], next: [line], done: {items: [{text, ts}], total}}
// lead: readLead's object or null. seenAt: readSeen's mark or null (then Done is the last 24 h).
function gather(db, now, { config, lead, seenAt }) {
  const ts = lead && Number.isFinite(lead.ts) ? lead.ts : null;
  const fresh = ts !== null && now - ts <= LEAD_STALE_S ? lead : null; // a stale file shows nothing of the lead's side
  const tasks = list(fresh && fresh.tasks);
  const doing = doingLines(db, now, config, fresh, tasks);
  if (!fresh) doing.push(ts === null ? "lead side unknown" : `lead side unknown since ${since(ts, now)}`);
  const done = doneList(db, now, fresh, seenAt);
  return { needs: store.openRows(db), doing: doing.map(oneLine), next: nextLines(db, tasks).map(oneLine),
    done: { ...done, items: done.items.map((i) => ({ ...i, text: oneLine(i.text) })) } };
}

// One JSON object from the project's Discord dir; null on any read error.
function readJson(project, name) {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(path.dirname(outbox.dirOf(project)), name), "utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch (_) { return null; }
}

// lead-board.json as the board's tick wrote it; `gather` judges its age against its own `now`.
const readLead = (project) => readJson(project, "lead-board.json");

// The bridge's mark (bridge-state.json user_seen_at, epoch seconds), null before the user's first message.
function readSeen(project) {
  const v = (readJson(project, "bridge-state.json") || {}).user_seen_at;
  return Number.isFinite(v) ? v : null;
}

module.exports = { gather, readLead, readSeen };
