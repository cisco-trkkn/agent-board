"use strict";
// The thread loop (S3 b threads §1, §5, §6, Task 14): on every engine tick each idea thread moves on. A thinker is
// started, parked, closed, reopened or reported as crashed. The engine is the real core over a scratch database; the
// snapshot is board/panes.py's own and every outside effect is a recording seam (threads_loop_helpers.js).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { P, limitScreen, run: runWith } = require("./threads_loop_helpers");

const run = runWith(test);
const PARK = (h, key) => `[Desk] park: write your summary to ${path.join(h.dir(key), "summary.md")} now, with the line "Thread: ${key}", then end your turn`;
const CRASH = "The session ended unexpectedly; this thread is parked. Reply to reopen it.";
const PARKED = "parked; reply to reopen";
const QUESTION = ["Enter to select · ↑/↓ to navigate"];
const PERMISSION = ["Do you want to proceed?", "❯ 1. Yes", "  2. No"];
const starts = (h, key) => h.w.launches.filter((l) => l.thread === key);
const exits = (h, pane) => h.typed(pane).filter((l) => l === "/exit").length;
const states = (h, ...keys) => keys.map((k) => h.thread(k).state);
const old = (h, key, name) => fs.utimesSync(path.join(h.dir(key), name), h.clock.t - 9000, h.clock.t - 9000);

// ---- opening ---------------------------------------------------------------------------------------------------

run("opening: no start before Discord has made the thread; then one start, and active once the transcript shows the brief", async (h) => {
  h.say("think faster board startup");
  await h.tick(3);
  const key = "idea:faster-board-startup";
  assert.deepEqual(h.w.launches, [], "started without a thread id");
  h.opened(key, "9001");
  await h.tick();
  const [l] = h.w.launches;
  assert.deepEqual([h.w.launches.length, l.window, l.thread, l.session], [1, "idea-faster-board-startup", key, P]);
  assert.deepEqual(l.argv.slice(0, 8), ["tmux-ctl", "_launch", "--role", "thinker", "--window", "idea-faster-board-startup", "--thread", key]);
  assert.equal(l.brief, path.join(h.dir(key), "brief.md"));
  for (const part of [`Thread: ${key}`, "Title: faster board startup", "faster board startup", `Folder: ${h.dir(key)}`, "New idea"]) assert.ok(l.text.includes(part), `the brief lacks ${part}:\n${l.text}`);
  await h.tick(4);
  assert.equal(h.w.launches.length, 1, "a second start");
  assert.deepEqual([h.thread(key).state, h.thread(key).pane], ["opening", l.pane]);
  h.boot(key);
  await h.tick();
  assert.equal(h.thread(key).state, "active");
  await h.tick(3);
  assert.equal(h.w.launches.length, 1);
  assert.deepEqual(h.typed(l.pane), []);
  assert.deepEqual(h.posts(), []);
});

// The message is in the log before any session has read it, so a log alone does not mean that one worked here.
// mutation: read the log's time after forBrief -> the first brief fails; take any log for a session's -> the second fails
run("opening: a new idea with a message waiting is briefed as new, also at its second start", async (h) => {
  h.say("think alpha");
  await h.tick();
  h.msg("idea:alpha", "and also this");
  h.opened("idea:alpha", "9001");
  await h.tick(6);   // 60 s without its brief: closed and started once more
  const briefs = starts(h, "idea:alpha").map((l) => l.text);
  assert.equal(briefs.length, 2);
  for (const text of briefs) {
    assert.ok(text.includes("New idea"), text);
    assert.ok(!text.includes("had a session before"), text);
    assert.match(text, /^- Messages not handled yet: /m);
  }
  assert.equal(fs.readFileSync(path.join(h.dir("idea:alpha"), "log.md"), "utf8").match(/ user\nand also this\n/g).length, 1);
  // a session read it, then crashed with no summary: the next brief goes on from the log
  h.boot("idea:alpha");
  await h.tick();
  h.drop(h.thinker("idea:alpha").pane);
  await h.tick(2);
  h.msg("idea:alpha", "still there?");
  await h.tick(2);
  const next = starts(h, "idea:alpha").at(-1).text;
  assert.ok(next.includes("had a session before") && next.includes("- Summary: none was written"), next);
  assert.ok(next.includes(`- Log: ${path.join(h.dir("idea:alpha"), "log.md")}, all of it`), next);
}, { caps: { t_start_s: 60 } });

run("opening: no thread id within t_start_s: the op once more, then parked with a line in the home channel", async (h) => {
  h.say("think alpha");
  await h.tick();
  assert.deepEqual(h.ops().map((o) => o.op), ["idea_thread"]);
  await h.tick(3);
  assert.deepEqual(h.ops(), []);
  await h.tick(2);   // 60 s
  assert.deepEqual(h.ops(), [{ op: "idea_thread", key: "idea:alpha", title: "alpha", home_text: 'Opened the thread "alpha" (1 of 3 active)' }]);
  await h.tick(5);
  assert.deepEqual(h.ops(), [{ op: "post", text: 'The thread "alpha" could not be opened in Discord; it is parked.', tier: "progress", mention_user: false }]);
  assert.equal(h.thread("idea:alpha").state, "parked");
  assert.deepEqual(h.w.launches, []);
  await h.tick(6);
  assert.deepEqual(h.ops(), []);
}, { caps: { t_start_s: 60 } });

run("opening: the id that comes after the repeated op still starts the session", async (h) => {
  h.say("think alpha");
  await h.tick(6);
  h.opened("idea:alpha", "9001");
  await h.tick();
  assert.equal(starts(h, "idea:alpha").length, 1);
}, { caps: { t_start_s: 60 } });

run("opening: no session within t_start_s: closed and started once more, then parked with a line saying why", async (h) => {
  h.say("think alpha");
  await h.tick();
  h.opened("idea:alpha", "9001");
  await h.tick();
  const first = h.thinker("idea:alpha").pane;
  await h.tick(4);   // 60 s without its brief
  assert.equal(exits(h, first), 1);
  assert.equal(starts(h, "idea:alpha").length, 2);
  assert.equal(h.thread("idea:alpha").state, "opening");
  const second = h.thinker("idea:alpha").pane;
  await h.tick(5);
  assert.equal(exits(h, second), 1);
  assert.equal(starts(h, "idea:alpha").length, 2);
  assert.deepEqual(states(h, "idea:alpha"), ["parked"]);
  assert.deepEqual(h.posts(), [["idea:alpha", "The session did not start (no session showed its brief after 2 starts); this thread is parked. Reply to try again."]]);
  await h.tick(6);
  assert.equal(starts(h, "idea:alpha").length, 2);
  assert.deepEqual(h.posts(), []);
}, { caps: { t_start_s: 60 } });

run("opening: a start the launcher refuses is tried once more and then said with its reason", async (h) => {
  h.w.refuse = "window idea-alpha exists";
  h.say("think alpha");
  await h.tick();
  h.opened("idea:alpha", "9001");
  await h.tick(10);
  assert.deepEqual(states(h, "idea:alpha"), ["parked"]);
  assert.deepEqual(h.posts(), [["idea:alpha", "The session did not start (tmux-ctl: window idea-alpha exists); this thread is parked. Reply to try again."]]);
}, { caps: { t_start_s: 60 } });

run("opening -> parked by `park`: the starting session is closed", async (h) => {
  h.say("think alpha");
  await h.tick();
  h.opened("idea:alpha", "9001");
  await h.tick();
  const pane = h.thinker("idea:alpha").pane;
  h.msg("idea:alpha", "park");
  await h.tick(2);
  assert.deepEqual([h.thread("idea:alpha").state, h.thread("idea:alpha").pane], ["parked", null]);
  assert.equal(exits(h, pane), 1);
  assert.equal(h.thinker("idea:alpha"), null);
  await h.tick(4);
  assert.equal(exits(h, pane), 1);
  assert.deepEqual(h.posts(), [["idea:alpha", PARKED]]);
});

run("opening: the move to `active` and the delivery of the brief's messages are one step", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.drop(pane);
  await h.tick(2);
  const id = h.msg(key, "still there?");   // reopens: the new brief names it
  await h.tick(2);
  assert.deepEqual([h.thread(key).state, h.messages(key).map((m) => [m.id, m.state, m.tries])], ["opening", [[id, "sent", 0]]]);
  // the engine dies on the write that marks the message delivered
  h.db.exec("CREATE TEMP TRIGGER die BEFORE UPDATE ON thread_messages WHEN NEW.state='delivered' BEGIN SELECT RAISE(ABORT, 'the engine died here'); END");
  h.db.exec("CREATE TEMP TRIGGER die2 BEFORE INSERT ON thread_messages WHEN NEW.state='delivered' BEGIN SELECT RAISE(ABORT, 'the engine died here'); END");
  h.boot(key);
  const err = [];
  const write = process.stderr.write;
  process.stderr.write = (s) => { err.push(String(s)); return true; };
  try { await h.tick(); } finally { process.stderr.write = write; }
  assert.match(err.join(""), /threads: idea:alpha: .*the engine died here/);
  assert.equal(h.thread(key).state, "opening", "active with messages nobody will ever mark delivered");
  h.db.exec("DROP TRIGGER die; DROP TRIGGER die2");
  await h.tick();
  assert.deepEqual([h.thread(key).state, h.messages(key).map((m) => m.state)], ["active", ["delivered"]]);
});

run("opening: a start wait does not run while the Mac sleeps: a 3-hour jump closes nothing", async (h) => {
  h.say("think alpha");
  await h.tick();
  h.opened("idea:alpha", "9001");
  await h.tick();
  const first = h.thinker("idea:alpha").pane;
  h.clock.t += 3 * 3600;
  await h.tick();
  assert.deepEqual([exits(h, first), starts(h, "idea:alpha").length], [0, 1], "a starting session was closed after a sleep");
  await h.tick(3);
  assert.deepEqual([exits(h, first), starts(h, "idea:alpha").length], [1, 2], "the start wait never ended");
}, { caps: { t_start_s: 60 } });

// ---- idle ------------------------------------------------------------------------------------------------------

const IDLE = { t_idle_s: 60, t_summary_s: 60 };

run("idle: parks after t_idle_s at its prompt, with the park line typed", async (h) => {
  const { key, pane } = await h.open("alpha");
  await h.tick(3);
  assert.equal(h.thread(key).state, "active");
  await h.tick(2);
  assert.deepEqual([h.thread(key).state, h.thread(key).park_reason], ["parking", "idle"]);
  assert.deepEqual(h.typed(pane), [PARK(h, key)]);
}, { caps: IDLE });

run("idle: a clock that jumps 3 hours between two ticks parks nothing", async (h) => {
  const { key } = await h.open("alpha");
  await h.tick();
  h.clock.t += 3 * 3600;
  await h.tick(2);
  assert.equal(h.thread(key).state, "active");
  await h.tick(3);
  assert.equal(h.thread(key).state, "parking", "it never parked after the jump");
}, { caps: { t_idle_s: 90, t_summary_s: 60 } });

for (const [name, block] of [
  ["a working session", (h, k) => { h.thinker(k).mod = "busy"; }],
  ["an open dialog", (h, k) => { Object.assign(h.thinker(k), { mod: "needs-you", screen: QUESTION }); }],
  ["a live helper of its own", (h, k) => { h.helper("alpha-recon", h.thinker(k).pane); }],
  ["a teammate whose starter is not known", (h) => { h.helper("stray", null); }],
  ["an undelivered message", (h, k) => { h.w.limit = true; h.msg(k, "hi"); }],
]) {
  run(`idle: ${name} keeps the thread from parking`, async (h) => {
    const { key } = await h.open("alpha");
    block(h, key);
    await h.tick(12);
    assert.equal(h.thread(key).state, "active");
  }, { caps: IDLE });
}

run("idle: a message from the user, or one from the thinker, starts the hour again", async (h) => {
  const { key, pane } = await h.open("alpha");
  await h.tick(3);
  h.msg(key, "hi");
  await h.tick();
  h.put(pane, "user", h.typed(pane).at(-1));
  await h.tick(3);
  assert.equal(h.thread(key).state, "active", "parked 45 s after a message from the user");
  // the thinker's `discord send` appends to log.md (Task 13)
  fs.appendFileSync(path.join(h.dir(key), "log.md"), "## 2026-12-22T10:00:00Z thinker\nhello\n\n");
  fs.utimesSync(path.join(h.dir(key), "log.md"), h.clock.t, h.clock.t);
  await h.tick(3);
  assert.equal(h.thread(key).state, "active", "parked 45 s after a message from the thinker");
  await h.tick(3);
  assert.equal(h.thread(key).state, "parking");
}, { caps: IDLE });

run("idle: a helper of another thinker does not hold this one", async (h) => {
  const a = await h.open("alpha");
  const b = await h.open("beta");
  h.helper("beta-recon", b.pane);
  await h.tick(6);
  assert.deepEqual(states(h, a.key, b.key), ["parking", "active"]);
}, { caps: IDLE });

run("idle: under a usage limit the hour does not run and nothing is typed: after 2 hours the thread is still active", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.w.limit = true;
  for (let i = 0; i < 16; i++) { h.clock.t += 435; await h.tick(); }   // 16 ticks of 450 s: 2 hours at its prompt
  assert.equal(h.thread(key).state, "active");
  assert.deepEqual(h.w.keys.filter((k) => k[2] === pane), []);
  assert.deepEqual(h.posts().map(([k, text]) => [k, text.startsWith("Paused: usage limit until ")]), [[key, true]]);
  h.w.limit = false;
  await h.tick(2);
  assert.equal(h.thread(key).state, "active", "the time under the limit counted as idle");
  await h.tick(4);
  assert.deepEqual([h.thread(key).state, h.typed(pane)], ["parking", [PARK(h, key)]]);
}, { caps: IDLE });

run("park: under a usage limit the summary waits do not run: no line, no second ask, no /exit", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.msg(key, "park");
  await h.tick();
  assert.deepEqual(h.typed(pane), [PARK(h, key)]);
  h.put(pane, "user", PARK(h, key));
  h.w.limit = true;
  for (let i = 0; i < 8; i++) { h.clock.t += 435; await h.tick(); }   // an hour
  assert.deepEqual([h.thread(key).state, h.typed(pane)], ["parking", [PARK(h, key)]]);
  h.summary(key);   // written before the limit hit: even then nothing is typed under it
  await h.tick(2);
  assert.deepEqual([h.thread(key).state, exits(h, pane)], ["parking", 0]);
  h.w.limit = false;
  await h.tick();
  assert.deepEqual([h.thread(key).state, exits(h, pane)], ["parked", 1]);
}, { caps: { t_summary_s: 60 } });

// ---- usage limit -----------------------------------------------------------------------------------------------

const minute = (ts) => ts - (ts % 60);   // the screen shows no seconds
const hhmm = (ts) => new Date(ts * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const PAUSED = (at) => `Paused: usage limit until ${at}. I'll pick this up after the reset.`;
// the thinker's screen says it hit its limit, with the reset `ahead` seconds from now -> the reset
function limitHit(h, key, ahead = 600) {
  const reset = minute(h.clock.t + ahead);
  h.thinker(key).screen = limitScreen(reset);
  return reset;
}
const past = (h, reset) => { h.clock.t = reset; };
const continues = (h, pane) => h.typed(pane).filter((l) => l === "continue").length;

run("usage limit: one line in each thread whose thinker is stopped, once, and none after the reset is seen again", async (h) => {
  const a = await h.open("alpha");
  const b = await h.open("beta");
  const reset = limitHit(h, a.key);
  await h.tick(5);
  assert.deepEqual(h.posts(), [[a.key, PAUSED(hhmm(reset))]]);
  assert.deepEqual([h.typed(a.pane), h.typed(b.pane)], [[], []]);
});

run("usage limit: with no readable time the line says so, and the hold ends after 30 minutes", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.thinker(key).screen = limitScreen(null);
  await h.tick(2);
  assert.deepEqual(h.posts(), [[key, PAUSED("the reset")]]);
  h.clock.t += 1700;
  await h.tick();
  assert.equal(continues(h, pane), 0);
  h.clock.t += 100;
  await h.tick();
  assert.equal(continues(h, pane), 1);
});

run("usage limit: after the reset the pending messages are typed, and no `continue`", async (h) => {
  const { key, pane } = await h.open("alpha");
  const reset = limitHit(h, key);
  await h.tick();
  h.msg(key, "are you there");
  await h.tick(2);
  assert.deepEqual(h.typed(pane), [], "typed under the limit");
  past(h, reset);
  await h.tick();
  assert.deepEqual([h.typed(pane).length, continues(h, pane)], [1, 0]);
  assert.ok(h.typed(pane)[0].startsWith("[Desk] message: read "));
  h.put(pane, "user", h.typed(pane)[0]);
  delete h.thinker(key).screen;
  await h.tick(5);
  assert.deepEqual([h.messages(key)[0].state, h.typed(pane).length], ["delivered", 1]);
});

run("usage limit: after the reset a thinker still at its limit screen is typed `continue` once; still there, the hold starts again with no second post", async (h) => {
  const { key, pane } = await h.open("alpha");
  const reset = limitHit(h, key);
  await h.tick();
  assert.equal(h.posts().length, 1);
  past(h, reset);
  await h.tick();
  assert.deepEqual(h.typed(pane), ["continue"]);
  h.put(pane, "user", "continue");   // taken, and the limit line is still the last thing on the screen
  await h.tick(5);
  assert.deepEqual([h.typed(pane), h.posts()], [["continue"], []]);
  h.msg(key, "still waiting");
  await h.tick(3);
  assert.deepEqual(h.typed(pane), ["continue"], "typed under the second hold");
  h.clock.t += 1800;
  await h.tick(2);
  assert.equal(h.typed(pane).length, 2, "the second hold never ended");
  assert.deepEqual(h.posts(), []);
});

run("usage limit: a thinker working under a stale limit line is not held again", async (h) => {
  const { key, pane } = await h.open("alpha");
  const reset = limitHit(h, key);
  await h.tick();
  past(h, reset);
  await h.tick();
  assert.deepEqual(h.typed(pane), ["continue"]);
  h.put(pane, "user", "continue");
  h.thinker(key).mod = "busy";   // working, the old line still on screen
  await h.tick(5);
  h.msg(key, "one more thing");
  await h.tick(3);
  assert.ok(h.typed(pane).some((l) => l.startsWith("[Desk] message: read ")), "the message was held: " + JSON.stringify(h.typed(pane)));
});

run("usage limit: `continue` with no user row is sent again as any other line, and is not typed a second time once taken", async (h) => {
  const { key, pane } = await h.open("alpha");
  limitHit(h, key, -120);   // first seen after its reset: no hold
  await h.tick();
  assert.deepEqual([h.typed(pane), h.enters(pane)], [["continue"], 1]);
  await h.tick(3);   // t_deliver_s: Enter alone, the line may be stranded in the input box
  assert.deepEqual([continues(h, pane), h.enters(pane)], [1, 2]);
  await h.tick(3);
  assert.equal(continues(h, pane), 2);
  h.put(pane, "user", "continue");
  delete h.thinker(key).screen;
  await h.tick(6);
  assert.equal(continues(h, pane), 2);
  assert.deepEqual(h.posts(), []);
});

run("usage limit: a line that clears leaves nothing to type, and a lead at its limit screen is never typed into", async (h) => {
  const { key, pane } = await h.open("alpha");
  const lead = { pane: "%90", pid: 9000, session: P, window: "claude", sid: "sid-90", mod: "ready", role: "lead", screen: limitScreen(minute(h.clock.t - 120)) };
  h.w.panes.push(lead);
  const reset = limitHit(h, key);
  await h.tick();
  delete h.thinker(key).screen;
  past(h, reset);
  await h.tick(5);
  assert.deepEqual(h.w.keys.filter((k) => k[2] === pane || k[2] === "%90"), []);
});

// ---- parking ---------------------------------------------------------------------------------------------------

const SUM = { t_summary_s: 60 };

run("park: the line is typed only at the prompt; a summary that names the thread ends it with `parked; reply to reopen`", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.thinker(key).mod = "busy";
  h.msg(key, "park");
  await h.tick(2);
  assert.equal(h.thread(key).state, "parking");
  assert.deepEqual(h.typed(pane), [], "typed into a working session");
  h.thinker(key).mod = "ready";
  await h.tick();
  assert.deepEqual(h.typed(pane), [PARK(h, key)]);
  h.put(pane, "user", PARK(h, key));
  h.summary(key, "Focus: no thread line\n");
  await h.tick();
  assert.equal(h.thread(key).state, "parking", "a summary without the Thread line counted");
  h.summary(key);
  await h.tick();
  const t = h.thread(key);
  assert.deepEqual([t.state, t.pane, t.summary, t.note], ["parked", null, path.join(h.dir(key), "summary.md"), null]);
  assert.equal(exits(h, pane), 1);
  assert.equal(h.thinker(key), null);
  assert.deepEqual(h.posts(), [[key, PARKED]]);
  assert.equal(h.enters(pane), 2, "the park line's Enter and /exit's");
  await h.tick(4);
  assert.deepEqual(h.posts(), []);
}, { caps: SUM });

run("park: a summary older than the request does not count", async (h) => {
  const { key } = await h.open("alpha");
  h.summary(key, undefined, h.clock.t - 500);
  h.msg(key, "park");
  await h.tick(3);
  assert.equal(h.thread(key).state, "parking");
}, { caps: SUM });

run("park: asked again after t_summary_s, closed after another with `the summary is missing`", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.msg(key, "park");
  await h.tick();
  assert.deepEqual(h.typed(pane), [PARK(h, key)]);
  h.put(pane, "user", PARK(h, key));
  await h.tick(3);
  assert.deepEqual(h.typed(pane), [PARK(h, key)]);
  await h.tick();   // 60 s
  assert.deepEqual(h.typed(pane), [PARK(h, key), PARK(h, key)]);
  h.put(pane, "user", PARK(h, key));
  await h.tick(3);
  assert.equal(h.thread(key).state, "parking");
  await h.tick();
  assert.deepEqual([h.thread(key).state, h.thread(key).note], ["parked", "no summary"]);
  assert.equal(exits(h, pane), 1);
  assert.deepEqual(h.posts(), [[key, "parked; the summary is missing, so the next session starts from the one before and the log. Reply to reopen."]]);
}, { caps: SUM });

run("park: a park line that was not taken gets Enter alone, never the line again before its time", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.msg(key, "park");
  await h.tick();
  assert.equal(h.enters(pane), 1);
  await h.tick();
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 2]);
  await h.tick(2);
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 2]);
}, { caps: SUM });

run("park: the summary waits do not run while the Mac sleeps: a 3-hour jump neither asks again nor closes", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.msg(key, "park");
  await h.tick();
  h.put(pane, "user", PARK(h, key));
  h.clock.t += 3 * 3600;
  await h.tick();
  assert.deepEqual([h.thread(key).state, h.typed(pane)], ["parking", [PARK(h, key)]], "asked again or closed on the first tick after a sleep");
  await h.tick(2);   // 60 s of ticks: the second ask
  assert.deepEqual(h.typed(pane), [PARK(h, key), PARK(h, key)]);
  h.put(pane, "user", PARK(h, key));
  h.clock.t += 3 * 3600;
  await h.tick();
  assert.equal(h.thread(key).state, "parking", "closed on the first tick after a sleep");
  await h.tick(3);
  assert.deepEqual([h.thread(key).state, h.thread(key).note], ["parked", "no summary"]);
}, { caps: SUM });

run("park: a session never asked (it works on) is not closed by a 3-hour jump either", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.thinker(key).mod = "busy";
  h.msg(key, "park");
  await h.tick();
  h.clock.t += 3 * 3600;
  await h.tick(2);
  assert.deepEqual([h.thread(key).state, exits(h, pane)], ["parking", 0]);
  await h.tick(8);
  assert.deepEqual([h.thread(key).state, exits(h, pane)], ["parked", 1]);
}, { caps: SUM });

run("park: the pane is read again before the park line: a dialog the snapshot missed gets nothing", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.w.panes.push({ pane: "%90", pid: 9000, session: P, window: "w1", sid: "sid-w1", mod: "ready", agent: "1", role: "worker" });
  h.w.stuck.add("%90");
  await h.tick();
  let asked = false;
  h.w.rules.push({ n: 99, check: () => { if (asked) return []; asked = true; return [{ kind: "close", subject: "%90", target: "%90" }]; } });
  h.w.onSleep = () => { Object.assign(h.thinker(key), { mod: "needs-you", screen: QUESTION }); };
  h.msg(key, "park");
  await h.tick();
  h.w.onSleep = null;
  assert.equal(h.w.kills.length, 1, "the watchdog's close did not run in this tick");
  assert.deepEqual([h.thread(key).state, h.w.keys.filter((k) => k[2] === pane)], ["parking", []]);
  Object.assign(h.thinker(key), { mod: "ready", screen: [] });
  await h.tick();
  assert.deepEqual(h.typed(pane), [PARK(h, key)]);
}, { caps: SUM });

run("park: a close that fails is tried once more on the next tick", async (h) => {
  const { key, pane } = await h.open("alpha");
  const pid = h.thinker(key).pid;
  h.w.stuck.add(pane);
  h.w.immortal.add(pid);
  h.msg(key, "park");
  await h.tick();
  h.summary(key);
  await h.tick();
  assert.deepEqual([h.thread(key).state, exits(h, pane)], ["parking", 2], "parked with its session alive");
  assert.deepEqual(h.posts(), []);
  h.w.immortal.delete(pid);
  await h.tick();
  assert.deepEqual([h.thread(key).state, h.thread(key).note, h.thinker(key)], ["parked", null, null]);
  assert.deepEqual(h.posts(), [[key, PARKED]]);
}, { caps: SUM });

run("park: a close that fails twice is said in the home channel and kept in the thread's note; the pane is left alone", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.w.stuck.add(pane);
  h.w.immortal.add(h.thinker(key).pid);
  h.msg(key, "park");
  await h.tick();
  h.summary(key);
  await h.tick(2);
  assert.deepEqual([h.thread(key).state, h.thread(key).note, exits(h, pane)], ["parked", "close failed", 4]);
  assert.deepEqual(h.posts().sort(), [[null, `The session of the thread "alpha" could not be closed (pane ${pane}); close its window by hand.`], [key, PARKED]]);
  await h.tick(4);
  assert.equal(exits(h, pane), 4, "closed again and again");
  assert.deepEqual(h.posts(), []);
  // the next reply starts a new session, and the old one is not taken for it
  h.msg(key, "again");
  await h.tick(2);
  assert.deepEqual([h.thread(key).state, starts(h, key).length], ["opening", 2]);
}, { caps: SUM });

// ---- the close of a session that shows a dialog: no /exit, no Enter ------------------------------------------------

for (const [state, screen] of [["permission", PERMISSION], ["question", QUESTION]]) {
  run(`park: a session in a ${state} dialog nobody answers is closed by pid: no /exit and no Enter go into the dialog`, async (h) => {
    const { key, pane } = await h.open("alpha");
    const pid = h.thinker(key).pid;
    Object.assign(h.thinker(key), { mod: "needs-you", screen });
    h.msg(key, "park");
    await h.tick(10);   // never at its prompt: closed after 2 * t_summary_s
    assert.deepEqual([h.thread(key).state, h.thread(key).note, h.thinker(key)], ["parked", "no summary", null]);
    assert.deepEqual(h.w.keys.filter((k) => k[2] === pane), [], "keys went into the dialog");
    assert.deepEqual(h.w.kills, [[pid, "SIGTERM"]]);
  }, { caps: SUM });
}

run("park: a dialog that opens while the session's helper is closed gets no /exit: the close reads the pane again", async (h) => {
  const { key, pane } = await h.open("alpha");
  const pid = h.thinker(key).pid;
  const mate = h.helper("alpha-recon", pane);
  h.w.stuck.add(mate.pane);   // /exit does not end the helper: its close waits, and time passes
  await h.tick();
  h.msg(key, "park");
  await h.tick();
  assert.deepEqual(h.typed(pane), [PARK(h, key)]);
  h.put(pane, "user", PARK(h, key));
  h.summary(key);
  h.w.onSleep = () => { const p = h.thinker(key); if (p) Object.assign(p, { mod: "needs-you", screen: PERMISSION }); };
  await h.tick();
  h.w.onSleep = null;
  assert.equal(exits(h, mate.pane), 2, "the helper's close did not wait in this tick");
  assert.deepEqual([exits(h, pane), h.enters(pane)], [0, 1], "/exit or Enter went into a dialog the snapshot did not show");
  assert.deepEqual(h.w.kills, [[mate.pid, "SIGTERM"], [pid, "SIGTERM"]]);
  assert.deepEqual([h.thread(key).state, h.thinker(key)], ["parked", null]);
}, { caps: SUM });

run("park: the helpers of the thinker are closed with it", async (h) => {
  const { key, pane } = await h.open("alpha");
  const mate = h.helper("alpha-recon", pane);
  const other = h.helper("stray", null);
  await h.tick();
  h.msg(key, "park");
  await h.tick();
  h.summary(key);
  await h.tick();
  assert.equal(h.thread(key).state, "parked");
  assert.deepEqual([exits(h, mate.pane), exits(h, pane), exits(h, other.pane)], [1, 1, 0]);
}, { caps: SUM });

run("a message during parking lets the park finish and then reopens the thread, holding its slot", async (h) => {
  const a = await h.open("alpha");
  const b = await h.open("beta");
  const c = await h.open("gamma");
  h.say("think delta");   // the fourth waits for a slot
  await h.tick();
  assert.deepEqual([h.thread("idea:delta").state, h.thread("idea:delta").wants_slot !== null], ["parked", true]);
  h.msg(a.key, "park");
  await h.tick();
  const id = h.msg(a.key, "wait, one more thing");
  await h.tick();
  assert.deepEqual([h.thread(a.key).state, h.thread(a.key).reopen], ["parking", 1]);
  assert.deepEqual(h.typed(a.pane), [PARK(h, a.key)], "the message was typed into the parking session");
  h.summary(a.key);
  await h.tick();
  assert.equal(exits(h, a.pane), 1);
  assert.deepEqual(states(h, a.key, b.key, c.key, "idea:delta"), ["opening", "active", "active", "parked"]);
  await h.tick();
  const l = starts(h, a.key).at(-1);
  assert.equal(starts(h, a.key).length, 2);
  assert.notEqual(l.pane, a.pane);
  const file = /^- Messages not handled yet: (.+)$/m.exec(l.text);
  assert.ok(file, l.text);
  assert.ok(fs.readFileSync(file[1], "utf8").includes(`message ${id}`));
  assert.ok(l.text.includes(`- Summary: ${path.join(h.dir(a.key), "summary.md")}`), l.text);
  assert.match(l.text, /read no ledger, plan or source/);
  assert.ok(!l.text.includes("New idea"));
  assert.deepEqual(h.posts().filter(([k]) => k === a.key), [], "a line for a park the user did not see");
  // the brief is the delivery: once shown, the message is delivered and in the log
  h.boot(a.key);
  await h.tick();
  assert.equal(h.thread(a.key).state, "active");
  assert.deepEqual(h.messages(a.key).map((m) => m.state), ["delivered"]);
  assert.match(fs.readFileSync(path.join(h.dir(a.key), "log.md"), "utf8"), /user\nwait, one more thing\n/);
  assert.deepEqual(h.typed(l.pane), []);
}, { caps: SUM });

run("a refresh: the summary is there already, so the session is closed unasked and a fresh one starts, with one line", async (h) => {
  const { key, pane } = await h.open("alpha");
  await h.tick();
  h.summary(key);   // the thinker wrote it, then ran `engine thread refresh`
  h.refresh(key);
  h.refresh(key);   // asked twice: one refresh
  await h.tick();
  assert.deepEqual(h.typed(pane), ["/exit"], "it was asked for a summary it had written");
  assert.equal(h.thread(key).state, "opening");
  await h.tick();
  assert.equal(starts(h, key).length, 2);
  assert.deepEqual(h.posts(), [[key, "Fresh session, same thread."]]);
  h.boot(key);
  await h.tick(3);
  assert.equal(h.thread(key).state, "active");
  assert.equal(starts(h, key).length, 2);
  assert.deepEqual(h.posts(), []);
}, { caps: SUM });

// ---- an engine tick between two watchdog ticks: the loop works on each snapshot once -------------------------------

run("a refresh, then an engine tick 5 s later: the closed session is not taken for the fresh one, and nothing crashes", async (h) => {
  const { key, pane } = await h.open("alpha");
  await h.tick();
  h.summary(key);
  h.refresh(key);
  await h.tick();
  assert.deepEqual([h.typed(pane), h.thread(key).state], [["/exit"], "opening"]);
  h.clock.t += 5;   // the engine ticks, the watchdog does not: no new snapshot
  await h.eng.tick();
  assert.deepEqual([h.thread(key).state, h.thread(key).pane, starts(h, key).length], ["opening", null, 1], "the closed session was taken for the new one");
  await h.tick();
  assert.equal(starts(h, key).length, 2);
  h.boot(key);
  await h.tick(3);
  assert.deepEqual([h.thread(key).state, h.thread(key).pane], ["active", starts(h, key).at(-1).pane]);
  assert.deepEqual(h.posts(), [[key, "Fresh session, same thread."]]);
}, { caps: SUM });

run("a message during parking, then an engine tick 5 s after the close: a second start and no crash line", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.msg(key, "park");
  await h.tick();
  h.msg(key, "wait, one more thing");
  await h.tick();
  h.summary(key);
  await h.tick();
  assert.deepEqual([exits(h, pane), h.thread(key).state], [1, "opening"]);
  h.clock.t += 5;
  await h.eng.tick();
  assert.deepEqual([h.thread(key).state, h.thread(key).pane, starts(h, key).length], ["opening", null, 1], "the closed session was taken for the new one");
  await h.tick();
  assert.equal(starts(h, key).length, 2);
  h.boot(key);
  await h.tick(3);
  assert.deepEqual([h.thread(key).state, h.thread(key).pane], ["active", starts(h, key).at(-1).pane]);
  assert.deepEqual(h.posts().filter(([, text]) => text === CRASH), []);
  assert.deepEqual(h.messages(key).map((m) => m.state), ["delivered"]);
}, { caps: SUM });

// ---- the brief's mark is its start's own ---------------------------------------------------------------------------

run("opening: every start's brief has its own mark", async (h) => {
  const { key, pane } = await h.open("alpha");
  const mark = (text) => /^Brief: .+$/m.exec(text)[0];
  h.drop(pane);
  await h.tick(2);
  h.msg(key, "again");
  await h.tick(2);
  const [one, two] = starts(h, key);
  assert.equal(starts(h, key).length, 2);
  assert.notEqual(mark(one.text), mark(two.text));
  assert.ok(!mark(two.text).includes(mark(one.text)) && !mark(one.text).includes(mark(two.text)), "one mark is inside the other");
  assert.ok(mark(two.text).includes(path.join(h.dir(key), "brief.md")));
});

run("opening: an earlier session of the thread, still on its pane, is not taken for the new one, across an engine restart", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.w.stuck.add(pane);
  h.w.immortal.add(h.thinker(key).pid);
  h.msg(key, "park");
  await h.tick();
  h.summary(key);
  await h.tick(2);
  assert.deepEqual([h.thread(key).state, h.thread(key).note], ["parked", "close failed"]);
  h.msg(key, "again");
  await h.tick(2);
  assert.deepEqual([h.thread(key).state, starts(h, key).length], ["opening", 2]);
  const fresh = starts(h, key).at(-1);
  h.restart();   // the engine forgets which pane it could not close
  await h.tick(2);
  assert.deepEqual([h.thread(key).state, h.thread(key).pane], ["opening", fresh.pane], "the old session's transcript counted as the new brief");
  h.put(fresh.pane, "user", fresh.text);   // the new session shows its brief
  await h.tick();
  assert.deepEqual([h.thread(key).state, h.thread(key).pane, starts(h, key).length], ["active", fresh.pane, 2]);
}, { caps: SUM });

run("a refresh with a summary from before this session asks for one first", async (h) => {
  h.say("think alpha");
  await h.tick();
  h.summary("idea:alpha", undefined, h.clock.t - 500);
  h.opened("idea:alpha", "9001");
  await h.tick();
  h.boot("idea:alpha");
  await h.tick();
  const pane = h.thinker("idea:alpha").pane;
  h.refresh("idea:alpha");
  await h.tick();
  assert.deepEqual(h.typed(pane), [PARK(h, "idea:alpha")]);
}, { caps: SUM });

run("a refresh of a thread that is not active is dropped with its state", async (h) => {
  h.say("think alpha");
  await h.tick();
  h.refresh("idea:alpha");
  await h.tick();
  assert.deepEqual({ ...h.db.prepare("SELECT state, reason FROM inbox WHERE kind='thread_refresh'").get() }, { state: "dropped", reason: "thread idea:alpha is opening" });
});

// ---- a vanished thinker ----------------------------------------------------------------------------------------

run("crash: an active thinker that vanishes gives one line, `parked`, its helpers closed, and the next reply a brief with the summary and the log since", async (h) => {
  const { key, pane } = await h.open("alpha");
  const mate = h.helper("alpha-recon", pane);
  h.summary(key, undefined, h.clock.t - 100);
  fs.writeFileSync(path.join(h.dir(key), "log.md"), "## 2026-12-22T10:00:00Z thinker\nhello\n\n");
  await h.tick();
  h.drop(pane);
  await h.tick();
  assert.equal(h.thread(key).state, "active", "one snapshot without the pane is not a crash yet");
  await h.tick();
  const t = h.thread(key);
  assert.deepEqual([t.state, t.note, t.pane], ["parked", "crashed", null]);
  assert.deepEqual(h.posts(), [[key, CRASH]]);
  assert.equal(exits(h, mate.pane), 1);
  await h.tick(4);
  assert.deepEqual(h.posts(), []);
  assert.equal(starts(h, key).length, 1, "restarted by itself");
  h.msg(key, "still there?");
  await h.tick(2);
  const l = starts(h, key).at(-1);
  assert.equal(starts(h, key).length, 2);
  assert.ok(l.text.includes(`- Summary: ${path.join(h.dir(key), "summary.md")}`), l.text);
  assert.match(l.text, new RegExp(`- Log: ${path.join(h.dir(key), "log.md").replace(/[.]/g, "\\.")}, the entries from \\d{4}-\\d\\d-\\d\\dT[0-9:]+Z on`));
  h.boot(key);
  await h.tick();
  assert.deepEqual([h.thread(key).state, h.thread(key).note], ["active", null]);
});

run("crash: from opening and from parking too", async (h) => {
  const b = await h.open("beta");   // first: open() reads the posts so far
  h.say("think alpha");
  await h.tick();
  h.opened("idea:alpha", "9001");
  await h.tick();
  h.drop(h.thinker("idea:alpha").pane);
  h.msg(b.key, "park");
  await h.tick();
  h.drop(b.pane);
  await h.tick(2);
  assert.deepEqual(states(h, "idea:alpha", b.key), ["parked", "parked"]);
  assert.deepEqual(h.posts().sort(), [["idea:alpha", CRASH], [b.key, CRASH]]);
  assert.equal(starts(h, "idea:alpha").length, 1);
});

run("parking: a thinker that ends by itself after writing its summary is a normal park", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.msg(key, "park");
  await h.tick();
  h.summary(key);
  h.drop(pane);
  await h.tick(2);
  assert.deepEqual([h.thread(key).state, h.thread(key).note], ["parked", null]);
  assert.deepEqual(h.posts(), [[key, PARKED]]);
});

run("an engine start with live thinkers restarts nothing; with none, every open thread is a crash", async (h) => {
  const a = await h.open("alpha");
  const b = await h.open("beta");
  h.restart();
  await h.tick(4);
  assert.deepEqual(states(h, a.key, b.key), ["active", "active"]);
  assert.equal(h.w.launches.length, 2);
  assert.deepEqual(h.posts(), []);
  h.eng.stop();
  h.drop(a.pane);
  h.drop(b.pane);   // the Mac went down
  h.restart();
  await h.tick(3);
  assert.deepEqual(states(h, a.key, b.key), ["parked", "parked"]);
  assert.deepEqual(h.posts().sort(), [[a.key, CRASH], [b.key, CRASH]]);
  assert.equal(h.w.launches.length, 2);
});

run("a pane id reused by another agent is not typed into", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.drop(pane);
  // a worker now has the thinker's pane id (the snapshot's `agent` flag makes it a worker)
  h.w.panes.push({ pane, pid: 4242, session: P, window: "w1", sid: "sid-w1", mod: "ready", agent: "1", role: "worker" });
  h.msg(key, "hi");
  await h.tick(3);
  assert.deepEqual(h.w.keys.filter((k) => k[2] === pane), []);
  assert.deepEqual([h.thread(key).state, h.thread(key).note], ["parked", "crashed"]);
  assert.deepEqual(h.posts(), [[key, CRASH]]);
});

// ---- a deleted thread ------------------------------------------------------------------------------------------

run("a deleted thread: its thinker is asked for its summary and closed, and nothing is posted to it", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.deleted(key, h.thread(key).thread_id);
  await h.tick();
  assert.equal(h.thread(key).state, "parking");
  assert.deepEqual(h.typed(pane), [PARK(h, key)]);
  h.summary(key);
  await h.tick(2);
  assert.deepEqual([h.thread(key).state, h.thread(key).note], ["parked", "deleted in Discord"]);
  assert.equal(exits(h, pane), 1);
  assert.deepEqual(h.posts(), [[null, 'The thread "alpha" was deleted in Discord; it is parked.']]);
}, { caps: SUM });

run("a deleted thread whose thinker writes no summary, or vanishes, is closed without a word", async (h) => {
  const a = await h.open("alpha");
  const b = await h.open("beta");
  h.deleted(a.key, h.thread(a.key).thread_id);
  h.deleted(b.key, h.thread(b.key).thread_id);
  await h.tick();
  h.ops();
  h.drop(b.pane);
  await h.tick(10);
  assert.deepEqual(states(h, a.key, b.key), ["parked", "parked"]);
  assert.deepEqual(h.posts(), []);
  assert.deepEqual([h.thread(a.key).note, h.thread(b.key).note], ["deleted in Discord", "deleted in Discord"]);
}, { caps: SUM });

run("a message row that comes after the thread was deleted is dropped: nothing stored, nothing reopened", async (h) => {
  const { key } = await h.open("alpha");
  h.deleted(key, h.thread(key).thread_id);
  await h.tick();
  h.msg(key, "a stale row");
  await h.tick();
  assert.deepEqual([h.thread(key).reopen, h.messages(key).length], [0, 0]);
  assert.deepEqual({ ...h.db.prepare("SELECT state, reason FROM inbox WHERE kind='thread_message' ORDER BY id DESC LIMIT 1").get() }, { state: "dropped", reason: `thread ${key} was deleted in Discord` });
}, { caps: SUM });

// ---- slots, helpers, the engine's end --------------------------------------------------------------------------

run("freed slots go to the oldest wants_slot", async (h) => {
  const a = await h.open("alpha");
  await h.open("beta");
  await h.open("gamma");
  h.say("think delta");
  await h.tick();
  h.say("think epsilon");
  await h.tick();
  assert.deepEqual(states(h, "idea:delta", "idea:epsilon"), ["parked", "parked"]);
  h.drop(a.pane);   // a crash frees a slot
  await h.tick(2);
  assert.deepEqual(states(h, a.key, "idea:delta", "idea:epsilon"), ["parked", "opening", "parked"]);
  assert.ok(h.ops().some((o) => o.op === "idea_thread" && o.key === "idea:delta"));
});

run("a helper window of a thinker gets @tc_thread once; the lead's and a stray one get none", async (h) => {
  const { key, pane } = await h.open("alpha");
  const mate = h.helper("alpha-recon", pane);
  const stray = h.helper("stray", null);
  await h.tick(4);
  const sets = h.w.keys.filter((k) => k[0] === "set-option");
  assert.deepEqual(sets, [["set-option", "-w", "-t", mate.pane, "@tc_thread", key]]);
  assert.ok(stray);
});

run("the engine does not end as idle while a thread is open, waits for a slot or has a message to hand over", async (h) => {
  process.env.TC_DESK_LINGER_S = "0";
  try {
    assert.equal(await h.eng.finish(), true, "an engine with no thread ends as before");
    const { key, pane } = await h.open("alpha");
    h.clock.t += 1000;
    assert.equal(await h.eng.finish(), false, "an active thread");
    h.msg(key, "park");
    await h.tick();
    h.summary(key);
    await h.tick();
    assert.equal(h.thread(key).state, "parked");
    assert.equal(exits(h, pane), 1);
    h.clock.t += 1000;
    assert.equal(await h.eng.finish(), true, "every thread parked");
  } finally { delete process.env.TC_DESK_LINGER_S; }
}, { caps: SUM });

run("a forced finish (`engine stop`) ends the engine while a thread is open, and leaves the thread as it is", async (h) => {
  process.env.TC_DESK_LINGER_S = "0";
  try {
    const { key } = await h.open("alpha");
    h.clock.t += 1000;
    assert.equal(await h.eng.finish(), false, "no stop asked: the open thread keeps the engine");
    assert.equal(await h.eng.finish({ force: true }), true);
    assert.equal(h.thread(key).state, "active");
  } finally { delete process.env.TC_DESK_LINGER_S; }
}, { caps: SUM });

run("with no thread the loop reads no snapshot of its own and writes nothing", async (h) => {
  await h.tick(3);
  const events = h.db.prepare("SELECT kind FROM events WHERE kind LIKE 'thread%'").all();
  assert.deepEqual(events, []);
  assert.equal(h.w.snaps, 3, "one snapshot per watchdog tick");
  assert.deepEqual(h.w.keys, []);
});
