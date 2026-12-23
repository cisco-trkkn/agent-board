"use strict";
// The thread loop (S3 b threads §1, §5, §6, Task 14): on every engine tick each idea thread moves on. A thinker is
// started, parked, closed, reopened or reported as crashed. The engine is the real core over a scratch database; the
// snapshot is board/panes.py's own and every outside effect is a recording seam (threads_loop_helpers.js).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { P, run: runWith } = require("./threads_loop_helpers");

const run = runWith(test);
const PARK = (h, key) => `[Desk] park: write your summary to ${path.join(h.dir(key), "summary.md")} now, with the line "Thread: ${key}", then end your turn`;
const CRASH = "The session ended unexpectedly; this thread is parked. Reply to reopen it.";
const PARKED = "parked; reply to reopen";
const QUESTION = ["Enter to select · ↑/↓ to navigate"];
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

run("with no thread the loop reads no snapshot of its own and writes nothing", async (h) => {
  await h.tick(3);
  const events = h.db.prepare("SELECT kind FROM events WHERE kind LIKE 'thread%'").all();
  assert.deepEqual(events, []);
  assert.equal(h.w.snaps, 3, "one snapshot per watchdog tick");
  assert.deepEqual(h.w.keys, []);
});
