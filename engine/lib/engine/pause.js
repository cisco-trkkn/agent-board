"use strict";
// Engine pauses (engine-desk-controls spec, Parts 3 and 5). Four kinds, each stored on its own: manual (desk_state
// `paused` = "1"), timed (`pause_until` = epoch s), usage threshold (`usage_pause:<limit>` = JSON {used, at, resets_at})
// and usage limit (core.js's pending `usage_reset` timer). The engine starts no job and no spec while any is active.
// Runtime thresholds are `threshold:<limit>` ("65" or "off"); `threshold_override:<limit>` (epoch s) is a resume that
// overrides a threshold pause until that limit's reset. Writes go through the caller's emit, one event per change.
// Pure over the database and the clock given, except tap() (reads the status-line tap files) and the pause file.
const fs = require("node:fs");
const path = require("node:path");
const paths = require("./paths");

const LIMITS = { weekly: "seven_day", "5h": "five_hour" };
const LABEL = { weekly: "weekly", "5h": "5-hour" };
const TAP_FRESH_S = 900; // an older tap counts as unknown; also how long a reset waits for a tap received after it

const get = (db, k) => { const r = db.prepare("SELECT value FROM desk_state WHERE key=?").get(k); return r && r.value !== null && r.value !== "" ? r.value : null; };
const row = (k, value, t) => ["desk_state", { key: k, value: value === null || value === undefined ? null : String(value), updated_at: t }];
const json = (s) => { try { return JSON.parse(s); } catch (_) { return null; } };
const pad = (n) => String(n).padStart(2, "0");

// "07:00" -> the next local 07:00 after t (today, else tomorrow); "2h" / "30m" -> t plus that. null: not a time.
function parseWhen(text, t) {
  const s = String(text === undefined || text === null ? "" : text).trim().toLowerCase();
  let m = /^([0-9]{1,4})(h|m)$/.exec(s);
  if (m) { const n = Number(m[1]); return n > 0 ? t + n * (m[2] === "h" ? 3600 : 60) : null; }
  m = /^([01]?[0-9]|2[0-3]):([0-5][0-9])$/.exec(s);
  if (!m) return null;
  const d = new Date(t * 1000);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() / 1000 <= t) d.setDate(d.getDate() + 1);
  return d.getTime() / 1000;
}

// A resume time as the user reads it: local HH:MM, with the date in front when it is a day or more away.
function fmt(s, t) {
  const d = new Date(s * 1000);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return s - t >= 86400 ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}` : hm;
}

// The threshold per limit, a whole 1..100 or null: the runtime setting ("off" is none) over engine.json usage_thresholds.
function thresholds(db, config) {
  const out = {};
  for (const lim of Object.keys(LIMITS)) {
    const rt = get(db, `threshold:${lim}`);
    const pol = config && config.usage_thresholds ? config.usage_thresholds[lim] : undefined;
    let v = null;
    if (rt === "off") v = null;
    else if (rt !== null) v = Number(rt);
    else if (pol !== undefined && pol !== null) v = Number(pol);
    out[lim] = Number.isInteger(v) && v >= 1 && v <= 100 ? v : null;
  }
  return out;
}

// The newest status-line tap with rate_limits, when received within TAP_FRESH_S of t:
// {received_at, weekly: {used, resets_at}, "5h": {used, resets_at}} (a limit the tap lacks is absent). Else null.
function tap(t) {
  const dir = path.join(paths.stateDir(), "statusline");
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith(".json")); } catch (_) { return null; }
  let newest = null;
  for (const f of names) {
    let o = null;
    try { o = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (_) { o = null; }
    if (o && typeof o === "object" && o.rate_limits && (!newest || (o.received_at || 0) > (newest.received_at || 0))) newest = o;
  }
  if (!newest || !(t - (newest.received_at || 0) <= TAP_FRESH_S)) return null;
  const out = { received_at: newest.received_at };
  for (const [lim, k] of Object.entries(LIMITS)) {
    const w = newest.rate_limits[k];
    if (w && typeof w.used_percentage === "number") out[lim] = { used: w.used_percentage, resets_at: w.resets_at };
  }
  return out;
}

// Every active pause, manual, timed, threshold (weekly, 5h), usage limit: [{kind, reason, until, limit?}].
function active(db, t) {
  const out = [];
  if (get(db, "paused") === "1") out.push({ kind: "manual", reason: "by you", until: null });
  const until = Number(get(db, "pause_until"));
  if (until > t) out.push({ kind: "timed", reason: "by you", until });
  for (const lim of Object.keys(LIMITS)) {
    const o = json(get(db, `usage_pause:${lim}`));
    if (o) out.push({ kind: "threshold", limit: lim, reason: `${LABEL[lim]} usage ${o.used}% (threshold ${o.at}%)`, until: o.resets_at || null });
  }
  const u = db.prepare("SELECT due_at FROM timers WHERE kind='usage_reset' AND fired_at IS NULL ORDER BY due_at DESC LIMIT 1").get();
  if (u) out.push({ kind: "usage_limit", reason: "usage limit", until: u.due_at });
  return out;
}

const line = (p, t) => `[Engine] paused: ${p.reason}${p.until ? ` until ${fmt(p.until, t)}` : ""}`;

// `[Engine] resumed: <reason>`, naming every pause that still holds (left: the active() entries the resume does not end).
function resumedText(reason, left, t) {
  const still = left.map((p) => {
    const till = p.until > t ? ` until ${fmt(p.until, t)}` : "";
    return p.kind === "usage_limit" ? `; the usage limit still holds${till}` : `; still paused: ${p.reason}${till}`;
  });
  return `[Engine] resumed: ${reason}${still.join("")}`;
}

// The status lines: one per active pause, then the thresholds set (none set: no line).
function describe(db, t, config) {
  const out = active(db, t).map((p) => `paused: ${p.reason}${p.until ? ` until ${fmt(p.until, t)}` : ""}`);
  const th = thresholds(db, config);
  const set = Object.keys(LIMITS).filter((l) => th[l] !== null).map((l) => `${l} ${th[l]}%`);
  if (set.length) out.push(`thresholds: ${set.join(", ")}`);
  return out;
}

// The user pauses: until null is indefinite (manual), else timed. One `engine_paused` event; returns its line. A
// timed pause replaces a manual one, so the engine resumes at that time, and its line says so.
function pauseNow(emit, db, t, until) {
  const replaces = !!until && get(db, "paused") === "1";
  const text = line({ reason: "by you", until: until || null }, t) + (replaces ? "; it replaces the pause without an end" : "");
  const rows = [until ? row("pause_until", until, t) : row("paused", "1", t)];
  if (replaces) rows.push(row("paused", "0", t));
  emit("engine_paused", { rows, pause: until ? "timed" : "manual",
    reason: "by you", until: until || null, text });
  return text;
}

// The user resumes: manual and timed pauses end, and each threshold pause is overridden until its limit resets. A
// usage-limit pause stays. One `engine_resumed` event when anything changed; returns the reply text.
function resumeNow(emit, db, t) {
  const rows = [];
  if (get(db, "paused") === "1") rows.push(row("paused", "0", t));
  if (get(db, "pause_until") !== null) rows.push(row("pause_until", null, t));
  for (const lim of Object.keys(LIMITS)) {
    const o = json(get(db, `usage_pause:${lim}`));
    if (o) rows.push(row(`usage_pause:${lim}`, null, t), row(`threshold_override:${lim}`, o.resets_at, t));
  }
  if (!rows.length) return "nothing is paused";
  const text = resumedText("by you", active(db, t).filter((p) => p.kind === "usage_limit"), t);
  emit("engine_resumed", { rows, reason: "by you", text });
  return text;
}

// A runtime threshold for one limit: a whole 1..100, or "off". One `threshold_set` event; returns the reply text.
function setThreshold(emit, t, limit, at) {
  const text = `threshold ${limit}: ${at === "off" ? "off" : `${at}%`}`;
  emit("threshold_set", { rows: [row(`threshold:${limit}`, at, t)], limit, at, text });
  return text;
}

// One tick's threshold decision: {start: [{limit, used, at, resets_at}], clear: [limit], unknown}. `start` also holds a
// pause whose reset came with usage still at or over its threshold (a tap received after the reset says so); a reset
// with no such tap within TAP_FRESH_S clears. `unknown`: a threshold is set and the tap has nothing fresh for it.
// tapNow: tap(t). Comparison is >= on the raw used_percentage (64.9 does not trip 65).
function check(db, t, config, tapNow) {
  const th = thresholds(db, config);
  const out = { start: [], clear: [], unknown: false };
  for (const lim of Object.keys(LIMITS)) {
    const at = th[lim];
    const cur = json(get(db, `usage_pause:${lim}`));
    const w = tapNow ? tapNow[lim] : undefined;
    if (cur) {
      if (at === null) { out.clear.push(lim); continue; }
      if (t < cur.resets_at) continue;
      if (w && tapNow.received_at > cur.resets_at) {
        if (w.used >= at) out.start.push({ limit: lim, used: w.used, at, resets_at: w.resets_at });
        else out.clear.push(lim);
      } else if (t > cur.resets_at + TAP_FRESH_S) out.clear.push(lim);
      continue;
    }
    if (at === null) continue;
    const over = Number(get(db, `threshold_override:${lim}`));
    // a resume holds until that reset, and after it against any tap still reading the window it overrode
    if (over && (t < over || (w && w.resets_at <= over))) continue;
    if (!w) { out.unknown = true; continue; }
    if (w.used >= at) out.start.push({ limit: lim, used: w.used, at, resets_at: w.resets_at });
  }
  return out;
}

// The rows and line of a threshold pause starting (running: a job is still at work, and finishes first).
const startRow = (s, t) => row(`usage_pause:${s.limit}`, JSON.stringify({ used: s.used, at: s.at, resets_at: s.resets_at }), t);
const clearRows = (lim, t) => [row(`usage_pause:${lim}`, null, t), row(`threshold_override:${lim}`, null, t)];
const thresholdLine = (s, t, running) => (running
  ? `[Engine] pausing after the running job: ${LABEL[s.limit]} usage ${s.used}% (threshold ${s.at}%)`
  : `[Engine] paused: ${LABEL[s.limit]} usage ${s.used}% (threshold ${s.at}%) until ${fmt(s.resets_at, t)}`);

// The board's view, <engineDir>/<project>.pause.json (board/engine_pause.py reads it, runs no command):
// {paused, reason, until, stopped_by_user, updated_at}. until: the latest end of the active pauses, null when one has none
// or one is held past its end (a threshold pause waiting after its reset): the board reads a past until as run out.
const filePath = (project) => path.join(paths.engineDir(), `${project}.pause.json`);
function fileText(db, t, stopped) {
  const a = active(db, t);
  const until = !a.length || a.some((p) => !(p.until > t)) ? null : Math.max(...a.map((p) => p.until));
  return JSON.stringify({ paused: a.length > 0, reason: a.length ? a[0].reason : null, until, stopped_by_user: !!stopped });
}
function writeFile(project, text, t) {
  const f = filePath(project);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.tmp`, JSON.stringify({ ...JSON.parse(text), updated_at: t }));
  fs.renameSync(`${f}.tmp`, f);
}
function readFile(project) { try { return JSON.parse(fs.readFileSync(filePath(project), "utf8")); } catch (_) { return null; } }

module.exports = { LIMITS, LABEL, TAP_FRESH_S, parseWhen, fmt, thresholds, tap, active, line, describe, pauseNow, resumeNow, setThreshold,
  resumedText, check, startRow, clearRows, thresholdLine, filePath, fileText, writeFile, readFile };
