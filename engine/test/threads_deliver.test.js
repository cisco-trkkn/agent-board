"use strict";
// A thread's messages reach its thinker (S3 b threads §2, Task 14): one file and one typed line per batch, proof of
// taking from the transcript, a retry that is Enter alone first, and nothing typed into a dialog or under a usage
// limit. The engine, the snapshot producer and the transcript rows are those of threads_loop_helpers.js.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { P, ROWS, run: runWith } = require("./threads_loop_helpers");
const deliver = require("../lib/threads/deliver");

const run = runWith(test);
const CAPS = { t_deliver_s: 30, t_deliver_tries: 3 };
const line = (h, key, n) => `[Desk] message: read ${path.join(h.dir(key), "messages", `${n}.md`)}`;
const files = (h, key) => { try { return fs.readdirSync(path.join(h.dir(key), "messages")).sort(); } catch (_) { return []; } };
const states = (h, key) => h.messages(key).map((m) => m.state);
const logged = (h, key) => [...fs.readFileSync(path.join(h.dir(key), "log.md"), "utf8").matchAll(/^## \S+ (user|thinker)\n(.*)$/gm)].map((m) => `${m[1]}: ${m[2]}`);
const PERMISSION = ["Do you want to proceed?", "❯ 1. Yes", "  2. No"];
const QUESTION = ["Enter to select · ↑/↓ to navigate"];

// ---- the proof ------------------------------------------------------------------------------------------------

test("taken: the rows that prove a typed line was taken, and the rows that do not", (t) => {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "tkn-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const text = "[Desk] message: read /s/threads/demo/a/messages/1.md";
  const file = (rows) => { const f = path.join(dir, `${Math.random()}.jsonl`); fs.writeFileSync(f, rows.map((r) => `${JSON.stringify(r)}\n`).join("")); return f; };
  assert.equal(deliver.taken(file([ROWS.user(text, "s")]), text), 1, "a line typed at the prompt");
  assert.equal(deliver.taken(file([ROWS.enqueue(text, "s")]), text), 1, "a line queued mid-turn");
  assert.equal(deliver.taken(file([ROWS.absorbed(text, "s")]), text), 1, "a queued line absorbed with a tool result");
  assert.equal(deliver.taken(file([ROWS.user(`${text}and the next task`, "s")]), text), 1, "a stranded line taken merged with the next text");
  assert.equal(deliver.taken(file([ROWS.readResult("/s/threads/demo/a/messages/1.md", "s")]), "/s/threads/demo/a/messages/1.md"), 0, "a tool result that names the file");
  assert.equal(deliver.taken(file([{ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } }]), text), 0, "the session's own words");
  assert.equal(deliver.taken(file([ROWS.user("something else", "s")]), text), 0);
  assert.equal(deliver.taken(path.join(dir, "none.jsonl"), text), 0, "no transcript");
  assert.equal(deliver.taken(null, text), 0);
  fs.writeFileSync(path.join(dir, "bad.jsonl"), `not json ${text}\n${JSON.stringify(ROWS.user(text, "s"))}\n`);
  assert.equal(deliver.taken(path.join(dir, "bad.jsonl"), text), 1, "a broken row is skipped");
});

// ---- at the prompt and mid-turn -------------------------------------------------------------------------------

run("at the prompt: one file, one line, a pause before Enter, and the user's text is never typed", async (h) => {
  const { key, pane } = await h.open("alpha");
  const id = h.msg(key, "please look at `rm -rf` $(date)");
  await h.tick();
  assert.deepEqual(h.typed(pane), [line(h, key, 1)]);
  assert.deepEqual(files(h, key), ["1.md"]);
  const i = h.w.keys.findIndex((k) => k[4] === line(h, key, 1));
  assert.deepEqual(h.w.keys.slice(i, i + 2), [["send-keys", "-t", pane, "-l", line(h, key, 1)], ["send-keys", "-t", pane, "Enter"]]);
  assert.ok(h.w.sleeps.some((s) => s > 0 && s < 2), "no pause between the line and Enter");
  for (const k of h.w.keys) assert.ok(!k.join(" ").includes("rm -rf"), `the user's text was typed: ${k.join(" ")}`);
  const m = h.messages(key)[0];
  assert.deepEqual([m.id, m.state, m.tries, m.file], [id, "sent", 1, path.join(h.dir(key), "messages", "1.md")]);
  const body = fs.readFileSync(m.file, "utf8");
  assert.match(body, new RegExp(`message ${id}`));
  assert.ok(body.includes("please look at `rm -rf` $(date)"));
  // proof: the `user` row of a line typed at the prompt
  h.put(pane, "user", line(h, key, 1));
  await h.tick();
  assert.deepEqual(states(h, key), ["delivered"]);
  const log = fs.readFileSync(path.join(h.dir(key), "log.md"), "utf8");
  assert.match(log, /^## \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z user\nplease look at `rm -rf` \$\(date\)\n\n/m);
  await h.tick(3);
  assert.deepEqual(h.typed(pane), [line(h, key, 1)], "a delivered line is not typed again");
  assert.deepEqual(h.posts(), []);
});

// mutation: append in delivered() instead of at the hand-over -> the reply comes first
run("log.md is in conversation order: a message is in it before the reply it gets", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.msg(key, "first");
  await h.tick();
  assert.deepEqual(logged(h, key), ["user: first"]);
  // the session answers before the engine has read its transcript (board/discord_send.py appends this)
  fs.appendFileSync(path.join(h.dir(key), "log.md"), "## 2026-12-22T10:00:00Z thinker\nthe answer\n\n");
  h.put(pane, "user", line(h, key, 1));
  await h.tick();
  assert.deepEqual(states(h, key), ["delivered"]);
  h.msg(key, "second");
  await h.tick(3);
  assert.deepEqual(logged(h, key), ["user: first", "thinker: the answer", "user: second"]);
});

test("proof: an enqueue row is `queued`, with or without assistant work after it; only a `user` row or an absorbed line is `read`", (t) => {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "prf-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const text = "[Desk] message: read /s/threads/demo/a/messages/1.md";
  const file = (rows) => { const f = path.join(dir, `${Math.random()}.jsonl`); fs.writeFileSync(f, rows.map((r) => `${JSON.stringify(r)}\n`).join("")); return f; };
  assert.equal(deliver.proof(file([ROWS.user(text, "s")]), text), "read", "typed at the prompt");
  assert.equal(deliver.proof(file([ROWS.enqueue(text, "s")]), text), "queued", "queued mid-turn, not read yet");
  assert.equal(deliver.proof(file([ROWS.assistant("working", "s"), ROWS.enqueue(text, "s")]), text), "queued", "assistant work before the line");
  assert.equal(deliver.proof(file([ROWS.enqueue(text, "s"), ROWS.assistant("working", "s")]), text), "queued", "assistant work after the line: the reply it was already writing");
  assert.equal(deliver.proof(file([ROWS.enqueue(text, "s"), ROWS.assistant("working", "s"), ROWS.user(text, "s")]), text), "read", "queued, the reply goes on, then sent as a turn");
  assert.equal(deliver.proof(file([ROWS.enqueue(text, "s"), ROWS.user(text, "s")]), text), "read", "queued, then sent as a turn");
  assert.equal(deliver.proof(file([ROWS.enqueue(text, "s"), ROWS.absorbed(text, "s")]), text), "read", "queued, then absorbed with a tool result");
  assert.equal(deliver.proof(file([ROWS.enqueue(text, "s"), ROWS.readResult("/x", "s")]), text), "queued", "a tool result after the line is not the model's work");
  assert.equal(deliver.proof(file([ROWS.assistant(text, "s")]), text), null, "the session's own words");
  assert.equal(deliver.proof(null, text), null);
});

run("mid-turn: the enqueue row means taken, not read: no second line, and `delivered` only on the `user` row", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.thinker(key).mod = "busy";
  h.msg(key, "one more thing");
  await h.tick();
  assert.deepEqual(h.typed(pane), [line(h, key, 1)]);
  h.put(pane, "enqueue", line(h, key, 1));
  await h.tick();
  assert.deepEqual(states(h, key), ["queued"]);
  await h.tick(6);   // well past t_deliver_s
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 1], "a queued line was typed or entered again");
  assert.deepEqual(states(h, key), ["queued"]);
  assert.deepEqual(h.posts(), []);
  h.put(pane, "user", line(h, key, 1));
  await h.tick();
  assert.deepEqual(states(h, key), ["delivered"]);
  assert.equal(fs.readFileSync(path.join(h.dir(key), "log.md"), "utf8").match(/ user\n/g).length, 1);
}, { caps: CAPS });

run("mid-turn: assistant work after the enqueue row delivers nothing; a second message goes while the first is queued", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.thinker(key).mod = "busy";
  h.msg(key, "first");
  await h.tick();
  h.put(pane, "enqueue", line(h, key, 1));
  h.msg(key, "second");
  await h.tick(2);
  assert.deepEqual(h.typed(pane), [line(h, key, 1), line(h, key, 2)]);
  assert.deepEqual(states(h, key), ["queued", "sent"]);
  h.put(pane, "assistant", "on it");   // the reply it was writing when the line came: it has not read the line
  await h.tick();
  assert.deepEqual(states(h, key), ["queued", "sent"], "assistant work counted as a read");
  h.put(pane, "absorbed", line(h, key, 1));   // a tool returns, and the queued line goes to the model with its result
  await h.tick();
  assert.deepEqual(states(h, key), ["delivered", "sent"]);
});

run("mid-turn: no proof while the session works: Enter alone is the first retry there too", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.thinker(key).mod = "busy";
  h.msg(key, "hi");
  await h.tick();
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 1]);
  await h.tick(2);   // 30 s, still working, no row
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 2], "the retry of a working session is not Enter alone");
  h.put(pane, "enqueue", line(h, key, 1));
  await h.tick(4);
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 2]);
  assert.deepEqual(states(h, key), ["queued"]);
}, { caps: CAPS });

// ---- a session that ends before it read a queued line ------------------------------------------------------------

run("a session that crashes with a queued message hands it to the next brief as undelivered", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.thinker(key).mod = "busy";
  const id = h.msg(key, "one more thing");
  await h.tick();
  h.put(pane, "enqueue", line(h, key, 1));
  await h.tick();
  assert.deepEqual(states(h, key), ["queued"]);
  h.drop(pane);   // it dies in its tool call
  await h.tick(2);
  assert.equal(h.thread(key).state, "parked");
  assert.deepEqual(states(h, key), ["failed"], "a queued message of a dead session counts as handed over");
  assert.deepEqual(logged(h, key), ["user: one more thing"]);
  h.msg(key, "still there?");
  await h.tick(2);
  const named = /^- Messages not handled yet: (.+)$/m.exec(h.w.launches.at(-1).text);
  assert.ok(named, h.w.launches.at(-1).text);
  const body = fs.readFileSync(named[1], "utf8");
  assert.ok(body.includes(`message ${id}`) && body.includes("one more thing") && body.includes("still there?"), body);
  h.boot(key);
  await h.tick();
  assert.deepEqual(states(h, key), ["delivered", "delivered"]);
  assert.deepEqual(logged(h, key), ["user: one more thing", "user: still there?"], "a message handed over twice is logged once");
});

run("enqueue, assistant work, then the session ends: the message is in the next brief", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.thinker(key).mod = "busy";
  const id = h.msg(key, "one more thing");
  await h.tick();
  h.put(pane, "enqueue", line(h, key, 1));
  h.put(pane, "assistant", "starting the long tool");   // the next block of the reply it was already writing
  await h.tick(2);
  assert.deepEqual(states(h, key), ["queued"], "assistant work counted as a read");
  h.drop(pane);   // it ends before the tool returns
  await h.tick(2);
  assert.equal(h.thread(key).state, "parked");
  h.msg(key, "still there?");
  await h.tick(2);
  const named = /^- Messages not handled yet: (.+)$/m.exec(h.w.launches.at(-1).text);
  assert.ok(named, h.w.launches.at(-1).text);
  const body = fs.readFileSync(named[1], "utf8");
  assert.ok(body.includes(`message ${id}`) && body.includes("one more thing"), body);
  h.boot(key);
  await h.tick();
  assert.deepEqual(states(h, key), ["delivered", "delivered"]);
});

run("a refresh with a queued message: the fresh session's brief names it", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.thinker(key).mod = "busy";
  const id = h.msg(key, "one more thing");
  await h.tick();
  h.put(pane, "enqueue", line(h, key, 1));
  await h.tick();
  assert.deepEqual(states(h, key), ["queued"]);
  h.summary(key);   // the summary is there already: the session is closed unasked, before it read the line
  h.refresh(key);
  await h.tick(2);
  assert.equal(h.w.launches.length, 2);
  const named = /^- Messages not handled yet: (.+)$/m.exec(h.w.launches.at(-1).text);
  assert.ok(named, h.w.launches.at(-1).text);
  assert.ok(fs.readFileSync(named[1], "utf8").includes(`message ${id}`));
  h.boot(key);
  await h.tick();
  assert.deepEqual(states(h, key), ["delivered"]);
});

// ---- the pane is read again before any key --------------------------------------------------------------------

run("a dialog that opens while the watchdog closes another pane gets no line: the tick's snapshot is not trusted", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.w.panes.push({ pane: "%90", pid: 9000, session: P, window: "w1", sid: "sid-w1", mod: "ready", agent: "1", role: "worker" });
  h.w.stuck.add("%90");   // /exit does not end it: the close waits, and time passes
  await h.tick();
  let asked = false;
  h.w.rules.push({ n: 99, check: () => { if (asked) return []; asked = true; return [{ kind: "close", subject: "%90", target: "%90" }]; } });
  h.w.onSleep = () => { Object.assign(h.thinker(key), { mod: "needs-you", screen: PERMISSION }); };
  h.msg(key, "hi");
  await h.tick();
  h.w.onSleep = null;
  assert.deepEqual(h.w.kills.map(([pid]) => pid), [9000], "the watchdog's close did not run in this tick");
  assert.deepEqual(h.w.keys.filter((k) => k[2] === pane), [], "keys went into a dialog the snapshot did not show");
  assert.deepEqual(states(h, key), ["new"]);
  Object.assign(h.thinker(key), { mod: "ready", screen: [] });
  await h.tick();
  assert.deepEqual(h.typed(pane), [line(h, key, 1)]);
});

run("the Enter retry reads the pane again too: a dialog the snapshot missed gets no Enter", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.w.panes.push({ pane: "%90", pid: 9000, session: P, window: "w1", sid: "sid-w1", mod: "ready", agent: "1", role: "worker" });
  h.w.stuck.add("%90");
  h.msg(key, "hi");
  await h.tick(2);
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 1]);
  let asked = false;
  h.w.rules.push({ n: 99, check: () => { if (asked) return []; asked = true; return [{ kind: "close", subject: "%90", target: "%90" }]; } });
  h.w.onSleep = () => { Object.assign(h.thinker(key), { mod: "needs-you", screen: PERMISSION }); };
  await h.tick();   // 30 s: the retry is due
  h.w.onSleep = null;
  assert.equal(h.w.kills.length, 1);
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 1], "Enter went into the dialog");
}, { caps: CAPS });

run("a delivery wait does not run while the Mac sleeps: a 3-hour jump brings no retry", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.msg(key, "hi");
  await h.tick();
  h.clock.t += 3 * 3600;
  await h.tick();
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 1], "retried on the first tick after the jump");
  await h.tick(2);
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 2], "the retry never came");
}, { caps: { t_deliver_s: 60, t_deliver_tries: 3 } });

run("a tool result that names the file is not proof", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.msg(key, "hi");
  await h.tick();
  h.put(pane, "readResult", path.join(h.dir(key), "messages", "1.md"));
  await h.tick();
  assert.deepEqual(states(h, key), ["sent"]);
});

for (const [name, screen] of [["permission", PERMISSION], ["question", QUESTION]]) {
  run(`nothing is typed into a ${name} dialog; the message waits and goes when it closes`, async (h) => {
    const { key, pane } = await h.open("alpha");
    Object.assign(h.thinker(key), { mod: "needs-you", screen });
    h.msg(key, "hi");
    await h.tick(4);
    assert.deepEqual(h.typed(pane), []);
    assert.equal(h.enters(pane), 0);
    assert.deepEqual(states(h, key), ["new"]);
    Object.assign(h.thinker(key), { mod: "ready", screen: [] });
    await h.tick();
    assert.deepEqual(h.typed(pane), [line(h, key, 1)]);
  });
}

run("a dialog that opens after the line was typed gets no retry, not even Enter", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.msg(key, "hi");
  await h.tick();
  const before = h.w.keys.length;
  Object.assign(h.thinker(key), { mod: "needs-you", screen: PERMISSION });
  await h.tick(6);
  assert.equal(h.w.keys.length, before);
  assert.deepEqual(states(h, key), ["sent"]);
}, { caps: CAPS });

run("several waiting messages are one file and one line, with each id, time, author, text and attachment", async (h) => {
  const { key, pane } = await h.open("alpha");
  Object.assign(h.thinker(key), { mod: "needs-you", screen: QUESTION });
  const a = h.msg(key, "first");
  // the bridge's own shape of a saved attachment (bridge.js, the thread_message row)
  const b = h.msg(key, "", { files: [{ name: "shot.png", path: path.join(h.dir(key), "files", "shot.png"), size: 3 }], author_id: "77" });
  const c = h.msg(key, "third");
  await h.tick(2);
  Object.assign(h.thinker(key), { mod: "ready", screen: [] });
  await h.tick();
  assert.deepEqual(h.typed(pane), [line(h, key, 1)]);
  assert.deepEqual(files(h, key), ["1.md"]);
  const body = fs.readFileSync(path.join(h.dir(key), "messages", "1.md"), "utf8");
  for (const id of [a, b, c]) assert.ok(body.includes(`message ${id}`), `no id ${id}`);
  assert.ok(body.indexOf("first") < body.indexOf("third"));
  assert.ok(body.includes(path.join(h.dir(key), "files", "shot.png")));
  assert.match(body, /author: 77/);
  assert.match(body, /time: \d{4}-\d\d-\d\dT/);
  assert.ok(!body.includes(path.join(h.dir(key), "messages", "1.md")), "the file names itself: a Read of it would look like proof");
  h.put(pane, "user", line(h, key, 1));
  await h.tick();
  assert.deepEqual(states(h, key), ["delivered", "delivered", "delivered"]);
  assert.match(fs.readFileSync(path.join(h.dir(key), "log.md"), "utf8"), /user\n\nfiles: shot\.png\n/);
});

run("a new message waits until the last line is taken, then goes as the next file", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.msg(key, "first");
  await h.tick();
  h.msg(key, "second");
  await h.tick();
  assert.deepEqual(h.typed(pane), [line(h, key, 1)], "a second line before the first was taken");
  assert.deepEqual(states(h, key), ["sent", "new"]);
  h.put(pane, "user", line(h, key, 1));
  await h.tick();
  assert.deepEqual(h.typed(pane), [line(h, key, 1), line(h, key, 2)]);
  assert.deepEqual(files(h, key), ["1.md", "2.md"]);
  assert.ok(!fs.readFileSync(path.join(h.dir(key), "messages", "2.md"), "utf8").includes("first"));
});

// ---- no proof --------------------------------------------------------------------------------------------------

run("no proof: Enter alone first, then the line again, then the thread says so and the messages are kept", async (h) => {
  const { key, pane } = await h.open("alpha");
  const id = h.msg(key, "hi");
  await h.tick();   // try 1
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 1]);
  await h.tick();   // 15 s: not due
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 1]);
  await h.tick();   // 30 s: try 2 is Enter alone
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 2]);
  await h.tick(2);  // try 3 is the same line for the same file
  assert.deepEqual([h.typed(pane), h.enters(pane)], [[line(h, key, 1), line(h, key, 1)], 3]);
  assert.deepEqual(h.posts(), []);
  await h.tick(2);
  assert.deepEqual(h.posts(), [[key, "I could not hand your message to the session; it is kept for the next one."]]);
  assert.deepEqual(states(h, key), ["failed"]);
  await h.tick(6);
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [2, 3], "typed after it gave up");
  assert.deepEqual(h.posts(), []);
  assert.deepEqual(files(h, key), ["1.md"]);
  assert.equal(h.thread(key).state, "active");
  // the next session: its brief names the message
  h.drop(pane);
  await h.tick(2);
  assert.equal(h.thread(key).state, "parked");
  h.msg(key, "are you there?");
  await h.tick(2);
  const brief = h.w.launches.at(-1).text;
  const named = /^- Messages not handled yet: (.+)$/m.exec(brief);
  assert.ok(named, brief);
  const body = fs.readFileSync(named[1], "utf8");
  assert.ok(body.includes(`message ${id}`) && body.includes("are you there?"), body);
}, { caps: CAPS });

run("proof that comes late, after the Enter retry, still counts once", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.msg(key, "hi");
  await h.tick(3);
  h.put(pane, "user", line(h, key, 1));
  await h.tick();
  assert.deepEqual(states(h, key), ["delivered"]);
  await h.tick(4);
  assert.deepEqual([h.typed(pane).length, h.enters(pane)], [1, 2]);
  assert.equal(fs.readFileSync(path.join(h.dir(key), "log.md"), "utf8").match(/ user\n/g).length, 1);
}, { caps: CAPS });

run("a crash between typing and the write of `sent`: a second line for the same file, not a second file", async (h) => {
  const { key, pane } = await h.open("alpha");
  const id = h.msg(key, "hi");
  h.w.failEnter = 1;   // the engine dies at the Enter of the first line
  await h.tick();
  assert.deepEqual(states(h, key), ["new"]);
  h.restart();
  await h.tick(2);
  assert.deepEqual(h.typed(pane), [line(h, key, 1), line(h, key, 1)]);
  assert.deepEqual(files(h, key), ["1.md"]);
  assert.ok(fs.readFileSync(path.join(h.dir(key), "messages", "1.md"), "utf8").includes(`message ${id}`), "the id lets the thinker see the repeat");
  assert.deepEqual(logged(h, key), ["user: hi"]);   // mutation: append for every row of the batch, with a file or not -> twice
  assert.deepEqual(states(h, key), ["sent"]);
});

run("the same crash with the line already taken: no second line", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.msg(key, "hi");
  h.w.failEnter = 1;
  await h.tick();
  h.put(pane, "user", line(h, key, 1));
  h.restart();
  await h.tick(2);
  assert.deepEqual(h.typed(pane), [line(h, key, 1)]);
  assert.deepEqual(states(h, key), ["delivered"]);
});

run("under a usage limit nothing is typed and the message is kept", async (h) => {
  const { key, pane } = await h.open("alpha");
  h.w.limit = true;
  h.msg(key, "hi");
  await h.tick(4);
  assert.deepEqual(h.typed(pane), []);
  assert.deepEqual(states(h, key), ["new"]);
  h.w.limit = false;
  await h.tick();
  assert.deepEqual(h.typed(pane), [line(h, key, 1)]);
});

run("a message that came while the session was starting goes once the brief is shown", async (h) => {
  h.say("think alpha");
  await h.tick();
  const key = "idea:alpha";
  h.opened(key, "9001");
  await h.tick();
  const pane = h.thinker(key).pane;
  h.msg(key, "and also this");   // after the brief was written
  await h.tick(2);
  assert.deepEqual(h.typed(pane), [], "typed before the brief was taken");
  h.boot(key);
  await h.tick(2);
  assert.deepEqual(h.typed(pane), [line(h, key, 1)]);
});
