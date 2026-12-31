"use strict";
// The pinned board (S4 d2 spec, "Design"): what needs the user, what is being worked on, what is next and what ended
// since they last wrote. `gather` reads the engine database and the objects given; only the readers touch files. Its
// result is plain data with no Discord markup, which `render` turns into the board's text. Every time here (events.ts,
// `now`, `seenAt`, the lead file's `ts` and `completed[].ts`) is in epoch seconds, fractions allowed.
const fs = require("node:fs");
const path = require("node:path");
const pause = require("../engine/pause");
const { graceOf, held, ENDED_AT_PROMPT } = require("../engine/queue");
const outbox = require("../questions/outbox");
const store = require("../questions/store");
const text = require("../questions/text");
const { isFailure } = require("../engine/integrate");
const { activeAsk, queueText, slug } = require("./actions");
const { DEFAULTS } = require("../engine/watch_caps");

const PLAN_RUN = "Plan & run:"; // board/discord_feed.py _PLAN_RUN
const LEAD_STALE_S = 30; // 3 x the board's 10 s tick
const DONE_SHOWN = 6;
const DAY_S = 86400;
const SPARES_PROJECT = "agent-board"; // board/tc_env.py HOST_PROJECT
const SPARES_LOW = 2; // fewer than this and the board says so

const list = (v) => (Array.isArray(v) ? v : []);
const isRun = (t) => String(t.subject).startsWith(PLAN_RUN);
const num = (id) => (/^[0-9]+$/.test(String(id)) ? Number(id) : null);
const oneLine = (s) => String(s).replace(/\s+/g, " "); // no trim: the ask keeps its own ends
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
  // queued is Next's, done is Done's, and an awaiting_you spec's question is in Needs you: it has a line here only while it
  // holds the queue, with the time it moves on (a countdown would change the board every minute)
  for (const s of db.prepare("SELECT * FROM specs WHERE state NOT IN ('queued','done') ORDER BY position, created_at").all()) {
    if (s.state === "awaiting_you") {
      const g = graceOf(db, s);
      if (g) out.push(`${slug(s.id)}: holding the queue, moves on at ${pause.fmt(g.until, now)}`);
      continue;
    }
    const tasksDone = s.state === "running" && s.runner === "lead" && counts;
    const what = s.state === "planning" ? "waiting for the lead's plan" : s.state;
    out.push(`${slug(s.id)}: ${tasksDone ? `tasks ${counts.done}/${counts.total}` : what}`);
  }
  // a plan the lead runs without the engine has no row: its own task is all that shows it
  const ids = specIds(db);
  for (const t of tasks.filter((t) => t.status === "in_progress" && isRun(t) && !inTable(String(t.subject), ids))) {
    out.push(`${planName(String(t.subject))}: ${counts ? `tasks ${counts.done}/${counts.total}` : "running"}`);
  }
  for (const j of db.prepare("SELECT id, window FROM jobs WHERE state='running' ORDER BY rowid").all()) {
    out.push(`job ${j.id}${j.window ? ` (${j.window})` : ""}`);
  }
  const ask = activeAsk(db);
  if (ask) out.push(`on-demand lead: ${ask.state}: ${oneLine(ask.ask).slice(0, 80)}`); // the ask's first 80 characters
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
  const m = PLAN_PATH.exec(rest);
  if (m) {
    const named = m[0].replace(/^~\//, ""); // a path under home, which the row holds in full
    return ids.some((id) => id === named || id.endsWith(`/${named}`) || named.endsWith(`/${id}`));
  }
  return ids.some((id) => titleKey(slug(id)) === titleKey(rest));
}

const specIds = (db) => db.prepare("SELECT id FROM specs").all().map((s) => s.id);

// The path a `Plan & run:` subject names, with its #part.
const PLAN_PATH = /[^\s`'"(]+\.md(#[A-Za-z0-9._-]+)?/;
// How a plan with no row is named: its spec's slug when the subject names a path, else its title.
const planName = (subject) => {
  const rest = subject.slice(PLAN_RUN.length).trim();
  const m = PLAN_PATH.exec(rest);
  return m ? slug(m[0]) : rest;
};

function nextLines(db, tasks) {
  // a parked spec whose answer is stored until another spec gives up the turn: no question is open for it any more
  const out = held(db).map(({ spec, wait }) => {
    const answered = ENDED_AT_PROMPT.includes(wait.answer) ? "" : ` answered ${wait.answer},`;
    return `${slug(spec.id)}:${answered} resumes when its turn comes`;
  });
  if (db.prepare("SELECT 1 FROM specs WHERE state='queued' LIMIT 1").get()) out.push(...queueText(db).split("\n"));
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
  for (const r of rows) specs.set(r.spec, { text: `${slug(r.spec)}: ${word(r.outcome)}`, ts: r.ts, word: word(r.outcome) });
  const ids = specIds(db);
  // a finished `Plan & run:` task of a spec in the table says nothing the spec's own line does not
  const completed = list(lead && lead.completed).filter((c) => c.ts > mark && !(isRun(c) && inTable(String(c.subject), ids)));
  const items = [...specs.values(), ...completed.map((c) => ({ text: `${c.subject}: done`, ts: c.ts, word: "done" }))]
    .sort((a, b) => b.ts - a.ts);
  const counts = {}; // per outcome word, over every entry
  for (const i of items) counts[i.word] = (counts[i.word] || 0) + 1;
  return { items: items.slice(0, DONE_SHOWN).map((i) => ({ text: i.text, ts: i.ts })), total: items.length, counts };
}

// The idea threads that are `active` (not opening or parking) and the cap `list` and the watchdog share, or null with none.
function threadCount(db) {
  try {
    const active = db.prepare("SELECT COUNT(*) AS n FROM threads WHERE state='active'").get().n;
    return active ? { active, max: DEFAULTS.t_max } : null;
  } catch (_) { return null; } // a database from before the threads
}

// spares: readSpares' count or null.
// -> {needs: open question rows, doing: [line], next: [line], done: {items: [{text, ts}], total, counts: {word: n}}, threads: {active, max} | null, spares: n | null}
// lead: readLead's object or null. seenAt: readSeen's mark or null (then Done is the last 24 h).
function gather(db, now, { config, lead, seenAt, spares = null }) {
  const ts = lead && Number.isFinite(lead.ts) ? lead.ts : null;
  const fresh = ts !== null && now - ts <= LEAD_STALE_S ? lead : null; // a stale file shows nothing of the lead's side
  const tasks = list(fresh && fresh.tasks);
  const doing = doingLines(db, now, config, fresh, tasks);
  if (!fresh) doing.push(ts === null ? "lead side unknown" : `lead side unknown since ${since(ts, now)}`);
  const done = doneList(db, now, fresh, seenAt);
  return { needs: store.openRows(db), threads: threadCount(db), spares, doing: doing.map(oneLine), next: nextLines(db, tasks).map(oneLine),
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

// The spare bots left (board/discord_spares.py): the folders of discord/_spare/ whose spare.json says `ok`. Only the
// agent-board project's board shows it, so every other project gets null. An unreadable spare is not left.
function readSpares(project) {
  if (project !== SPARES_PROJECT) return null;
  const root = path.join(path.dirname(path.dirname(outbox.dirOf(project))), "_spare");
  let names;
  try { names = fs.readdirSync(root); } catch (_) { return 0; }
  return names.filter((name) => {
    try { return JSON.parse(fs.readFileSync(path.join(root, name, "spare.json"), "utf8")).state === "ok"; } catch (_) { return false; }
  }).length;
}

// The board's text. CARD_MAX leaves room under Discord's 2000 characters a message; DOING_SHORT keeps a collapsed Doing entry on one line.
const CARD_MAX = 1900;
const DOING_SHORT = 60;
const HINT = "send `status` for the full board";
const PENDING = /^\+[0-9]+ other pending tasks?$/; // nextLines' count line
const DONE_TITLE = "Done since you last wrote";

const section = (title, entries) => (entries.length ? [title, ...entries].join("\n") : `${title}: nothing`);

function doneSection({ items, total }) {
  const earlier = total > items.length ? [`+${total - items.length} earlier`] : [];
  return section(DONE_TITLE, [...items.map((i) => i.text), ...earlier]);
}

function doneCounts(done) {
  if (!done.total) return doneSection(done);
  return `Done: ${done.total}, ${done.counts.merged || 0} merged, ${done.counts.failed || 0} failed`;
}

function nextCounts(next) {
  if (!next.length) return section("Next", next);
  const pending = next.filter((l) => PENDING.test(l));
  return [`Next: ${next.length - pending.length} queued`, ...pending].join(", ");
}

// The first `keep` Doing entries and a count of the rest.
const doingCut = (doing, keep) => section("Doing", [...doing.slice(0, keep), ...(keep < doing.length ? [`+${doing.length - keep} more`] : [])]);

// data: gather's result. items: [{row, buttons}] for its open rows (none given: no buttons). header: a first line.
// updated: epoch seconds. -> the needs_you outbox op; `text` fits CARD_MAX, `full` holds everything.
function render(data, { updated, header, items = data.needs.map((r) => ({ row: r, buttons: null })) }) {
  const title = `Needs you (${items.length})`;
  const all = text.needsLines(items, Infinity);
  const needs = items.length ? [title, ...all.lines].join("\n") : "Nothing needs you";
  const foot = `updated ${pause.fmt(updated, updated)}`;
  const threads = data.threads ? `Threads: ${data.threads.active} of ${data.threads.max} active` : null;
  // a line of its own like Threads: no collapse step drops it
  const spares = Number.isInteger(data.spares) && data.spares < SPARES_LOW ? `Spare bots: ${data.spares} left, top up at the Mac` : null;
  const page = (sections, collapsed) => [header, sections[0], threads, spares, ...sections.slice(1), collapsed ? `${HINT}\n${foot}` : foot].filter(Boolean).join("\n\n");
  const fits = (t) => text.textLength(t) <= CARD_MAX;
  const op = (t, rows, full) => ({ op: "needs_you", text: t, rows, full });

  const short = data.doing.map((l) => text.cut(l, DOING_SHORT));
  const next = section("Next", data.next);
  const full = page([needs, section("Doing", data.doing), next, doneSection(data.done)], false);
  if (fits(full)) return op(full, all.rows, full);

  // one collapse step at a time: Done, then Next, then Doing, then Doing's entries from the end
  const steps = [
    [section("Doing", data.doing), next, doneCounts(data.done)],
    [section("Doing", data.doing), nextCounts(data.next), doneCounts(data.done)],
  ];
  for (let keep = short.length; keep >= 0; keep--) steps.push([doingCut(short, keep), nextCounts(data.next), doneCounts(data.done)]);
  steps.push([]); // Needs you whole and alone, rather than cut to make room for counts
  for (const rest of steps) {
    const t = page([needs, ...rest], true);
    if (fits(t)) return op(t, all.rows, full);
  }

  // Needs you alone is too long: its first lines and a link to the first one left out
  const more = (n, card) => `+${n} more, open the board${card ? ` {{${card}}}` : ""}`;
  const room = CARD_MAX - text.textLength(page([`${title}\n${more(items.length, "c1")}`], true));
  const some = text.needsLines(items, room);
  const hidden = items[some.shown].row;
  return op(page([[title, ...some.lines, more(items.length - some.shown, hidden.card)].join("\n")], true), some.rows, full);
}

module.exports = { gather, readLead, readSeen, readSpares, render, since };
