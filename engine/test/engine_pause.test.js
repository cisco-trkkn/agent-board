"use strict";
// engine-desk-controls Parts 3 and 5: the pause module (engine/lib/engine/pause.js). A scratch database and a scratch
// TC_STATE (tmpEnv); the clock is passed in. TZ is fixed so "next 07:00" is checked in a zone that is not UTC.
process.env.TZ = "America/New_York";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpEnv } = require("./engine_helpers");
const dbm = require("../lib/engine/db");
const pause = require("../lib/engine/pause");

// 2026-01-15 12:00 in New York (17:00Z)
const NOON = Date.UTC(2026, 0, 15, 17, 0, 0) / 1000;

function mk(t) {
  const env = tmpEnv();
  const db = dbm.open("pause-test");
  const log = [];
  const emit = (kind, d) => {
    for (const [, r] of d.rows) db.prepare("INSERT OR REPLACE INTO desk_state (key, value, updated_at) VALUES (?, ?, ?)").run(r.key, r.value, r.updated_at);
    log.push({ kind, ...d });
  };
  const tapFile = (o) => {
    const dir = path.join(env.state, "statusline");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "s1.json"), JSON.stringify(o));
  };
  t.after(() => { db.close(); env.restore(); });
  return { env, db, log, emit, tapFile };
}

test("parseWhen: HH:MM is the next local occurrence, Nh and Nm add to now, anything else is null", () => {
  assert.equal(pause.parseWhen("13:30", NOON), NOON + 5400);
  assert.equal(pause.parseWhen("07:00", NOON), NOON + 19 * 3600, "a time already past today means tomorrow");
  assert.equal(pause.parseWhen("12:00", NOON), NOON + 86400, "now itself is past");
  assert.equal(pause.parseWhen("2h", NOON), NOON + 7200);
  assert.equal(pause.parseWhen("30m", NOON), NOON + 1800);
  for (const bad of ["", "0h", "24:00", "7", "tomorrow", "2d", "7:5", null]) assert.equal(pause.parseWhen(bad, NOON), null, String(bad));
});

test("fmt: local HH:MM, with the date when a day or more away", () => {
  assert.equal(pause.fmt(NOON + 3600, NOON), "13:00");
  assert.equal(pause.fmt(NOON + 2 * 86400, NOON), "2026-01-17 12:00");
});

test("manual and timed pauses are stored apart; resume clears both and says so once", (t) => {
  const h = mk(t);
  assert.deepEqual(pause.active(h.db, NOON), []);
  assert.equal(pause.pauseNow(h.emit, h.db, NOON, null), "[Engine] paused: by you");
  assert.equal(pause.pauseNow(h.emit, h.db, NOON, NOON + 3600), "[Engine] paused: by you until 13:00; the pause without an end still holds (resume ends both)");
  assert.deepEqual(pause.active(h.db, NOON).map((p) => [p.kind, p.until]), [["manual", null], ["timed", NOON + 3600]]);
  assert.deepEqual(pause.active(h.db, NOON + 3600).map((p) => p.kind), ["manual"], "a timed pause past its end is not active");
  assert.equal(pause.resumeNow(h.emit, h.db, NOON), "[Engine] resumed: by you");
  assert.deepEqual(pause.active(h.db, NOON), []);
  assert.deepEqual(h.log.map((e) => e.kind), ["engine_paused", "engine_paused", "engine_resumed"]);
  assert.equal(pause.resumeNow(h.emit, h.db, NOON), "nothing is paused");
  assert.equal(h.log.length, 3, "no event when nothing changed");
});

test("resume leaves a usage-limit pause and names it", (t) => {
  const h = mk(t);
  h.db.prepare("INSERT INTO timers (id, spec, job, kind, due_at, payload, fired_at) VALUES ('usage:1', NULL, NULL, 'usage_reset', ?, NULL, NULL)").run(NOON + 7200);
  pause.pauseNow(h.emit, h.db, NOON, null);
  assert.equal(pause.resumeNow(h.emit, h.db, NOON), "[Engine] resumed: by you; the usage limit still holds until 14:00");
  assert.equal(h.log.at(-1).text, "[Engine] resumed: by you; the usage limit still holds until 14:00", "the event names it too");
  assert.deepEqual(pause.active(h.db, NOON).map((p) => p.kind), ["usage_limit"]);
});

test("thresholds: runtime over engine.json, off is none, out of range is none", (t) => {
  const h = mk(t);
  const cfg = { usage_thresholds: { weekly: 65, "5h": 80 } };
  assert.deepEqual(pause.thresholds(h.db, {}), { weekly: null, "5h": null });
  assert.deepEqual(pause.thresholds(h.db, cfg), { weekly: 65, "5h": 80 });
  pause.setThreshold(h.emit, NOON, "weekly", 50);
  pause.setThreshold(h.emit, NOON, "5h", "off");
  assert.deepEqual(pause.thresholds(h.db, cfg), { weekly: 50, "5h": null });
  assert.deepEqual(pause.thresholds(h.db, { usage_thresholds: { weekly: 0 } }).weekly, 50);
  assert.deepEqual(pause.describe(h.db, NOON, cfg), ["thresholds: weekly 50%"]);
});

test("tap: the newest tap with rate_limits within 15 min, else null", (t) => {
  const h = mk(t);
  assert.equal(pause.tap(NOON), null);
  h.tapFile({ received_at: NOON - 60, rate_limits: { five_hour: { used_percentage: 36, resets_at: NOON + 3600 }, seven_day: { used_percentage: 64.9, resets_at: NOON + 86400 } } });
  assert.deepEqual(pause.tap(NOON), { received_at: NOON - 60, weekly: { used: 64.9, resets_at: NOON + 86400 }, "5h": { used: 36, resets_at: NOON + 3600 } });
  assert.equal(pause.tap(NOON + 901), null, "older than 15 min counts as unknown");
});

test("check: >= on the raw percentage, override until reset, a reset waits for a fresh tap, off clears", (t) => {
  const h = mk(t);
  const cfg = { usage_thresholds: { weekly: 65 } };
  const tapAt = (used, received_at = NOON, resets_at = NOON + 86400) => ({ received_at, weekly: { used, resets_at } });
  assert.deepEqual(pause.check(h.db, NOON, cfg, tapAt(64.9)), { start: [], clear: [], unknown: false }, "64.9 does not trip 65");
  assert.deepEqual(pause.check(h.db, NOON, cfg, null), { start: [], clear: [], unknown: true });
  const s = pause.check(h.db, NOON, cfg, tapAt(65)).start;
  assert.deepEqual(s, [{ limit: "weekly", used: 65, at: 65, resets_at: NOON + 86400 }]);
  h.emit("usage_threshold", { rows: [pause.startRow(s[0], NOON)] });
  assert.deepEqual(pause.active(h.db, NOON).map((p) => p.reason), ["weekly usage 65% (threshold 65%)"]);
  assert.equal(pause.thresholdLine(s[0], NOON, false), "[Engine] paused: weekly usage 65% (threshold 65%) until 2026-01-16 12:00");
  assert.equal(pause.thresholdLine({ ...s[0], used: 66 }, NOON, true), "[Engine] pausing after the running job: weekly usage 66% (threshold 65%)");
  // before the reset nothing changes
  assert.deepEqual(pause.check(h.db, NOON + 3600, cfg, tapAt(10, NOON + 3600)), { start: [], clear: [], unknown: false });
  // after the reset: a tap from before it is not enough; one after it decides; none within 15 min clears
  const R = NOON + 86400;
  assert.deepEqual(pause.check(h.db, R + 60, cfg, tapAt(10, R - 1)).clear, []);
  assert.deepEqual(pause.check(h.db, R + 60, cfg, tapAt(10, R + 30)).clear, ["weekly"]);
  assert.deepEqual(pause.check(h.db, R + 60, cfg, tapAt(70, R + 30, R + 7 * 86400)).start.map((x) => x.resets_at), [R + 7 * 86400]);
  assert.deepEqual(pause.check(h.db, R + 901, cfg, null).clear, ["weekly"]);
  // resume overrides it until the reset, then the threshold is watched again
  pause.resumeNow(h.emit, h.db, NOON);
  assert.deepEqual(pause.active(h.db, NOON), []);
  assert.deepEqual(pause.check(h.db, NOON + 60, cfg, tapAt(90, NOON + 60)).start, []);
  assert.deepEqual(pause.check(h.db, R + 1, cfg, tapAt(90, R + 1)).start, [], "still the overridden window's reading");
  assert.equal(pause.check(h.db, R, cfg, tapAt(90, R, R + 7 * 86400)).start.length, 1);
  // off clears an active threshold pause
  h.emit("usage_threshold", { rows: [pause.startRow(s[0], NOON)] });
  pause.setThreshold(h.emit, NOON, "weekly", "off");
  assert.deepEqual(pause.check(h.db, NOON, cfg, tapAt(90)).clear, ["weekly"]);
});

test("the pause file: paused, the first reason, the latest end (null when one has none), stopped_by_user", (t) => {
  const h = mk(t);
  const read = () => { pause.writeFile("pause-test", pause.fileText(h.db, NOON, false), NOON); return pause.readFile("pause-test"); };
  assert.deepEqual(read(), { paused: false, reason: null, until: null, stopped_by_user: false, updated_at: NOON });
  pause.pauseNow(h.emit, h.db, NOON, NOON + 600);
  assert.deepEqual(read(), { paused: true, reason: "by you", until: NOON + 600, stopped_by_user: false, updated_at: NOON });
  pause.pauseNow(h.emit, h.db, NOON, null);
  assert.equal(read().until, null);
  assert.equal(JSON.parse(pause.fileText(h.db, NOON, true)).stopped_by_user, true);
  assert.equal(pause.filePath("pause-test"), path.join(h.env.engineDir, "pause-test.pause.json"));
});
