"use strict";
// <discord dir>/<project>/lead-state.json for a project with a Discord bridge, written from the watchdog's pane snapshot.
// The keys and value forms are board/lead_state.py's (spec 2026-11-23-remote-lead-liveness §1), so the bridge's
// liveness.js keeps its marks and its ❓ reply. `tool` is null: the snapshot names no tool (plan B5).
const fs = require("node:fs");
const path = require("node:path");

const TAIL = 1024 * 1024;   // bytes of the lead transcript read from its end
const READ_MAX = 200;
const CHANNEL = "plugin:discord:discord";
const TAG = /<channel source="plugin:discord:discord"([^>]*)>([\s\S]*?)<\/channel>/g;
const MID = /\bmessage_id="([^"]+)"/;

const iso = (t) => new Date(t * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");

// The lead's snapshot row: a live pane with role `lead` in window `claude`, or undefined.
const leadRow = (snap) => snap.panes.find((p) => p.role === "lead" && p.window === "claude" && p.state !== "gone");

// down when the lead is missing or nobody holds the bot, needs_you when the lead pane waits on a dialog or permission
// prompt, busy while it works (or, at its prompt, while any other pane of the project does), else ready.
function classify(snap) {
  const lead = leadRow(snap);
  if (!lead) return { state: "down", reason: "no claude in the lead window" };
  if (lead.mcp_discord !== "connected") return { state: "down", reason: "bot not held" };
  if (lead.state === "permission" || lead.state === "question") return { state: "needs_you", reason: null };
  const busy = lead.state === "spinner" || (lead.state === "prompt" && snap.panes.some((p) => p !== lead && p.state === "spinner"));
  return { state: busy ? "busy" : "ready", reason: null };
}

const textOf = (content) => {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((b) => (b && b.type === "text" && typeof b.text === "string" ? b.text : "")).join("");
};

const fromChannel = (origin) => Boolean(origin) && origin.kind === "channel" && origin.server === CHANNEL;

function tailLines(file, size) {
  const start = Math.max(0, size - TAIL);
  const buf = Buffer.alloc(size - start);
  const fd = fs.openSync(file, "r");
  let n;
  try { n = fs.readSync(fd, buf, 0, buf.length, start); } finally { fs.closeSync(fd); }
  const lines = buf.toString("utf8", 0, n).split("\n");
  return start > 0 ? lines.slice(1) : lines;   // the first line of a mid-file read is partial
}

// {text, mid, queued}: the newest channel message the lead read and the number of channel messages still queued, from the
// transcript's tail. Cached in `cache` by (size, mtimeMs): an unchanged file is not read again, and a tail with no
// channel row (the message slid out of the window) keeps the earlier read.
function transcriptInfo(file, cache) {
  const none = { text: null, mid: null, queued: 0 };
  if (!file) return none;
  let st, lines;
  try { st = fs.statSync(file); } catch (_) { return none; }
  const key = `${st.size}:${st.mtimeMs}`;
  const hit = cache.get(file);
  if (hit && hit.key === key) return hit.info;
  try { lines = tailLines(file, st.size); } catch (_) { return none; }
  let text = null;
  let mid = null;
  const pending = [];   // queued prompt contents, FIFO
  for (const l of lines) {
    let r;
    try { r = JSON.parse(l); } catch (_) { continue; }
    if (!r || typeof r !== "object") continue;
    if (r.type === "queue-operation") {
      const c = r.content;
      if (r.operation === "enqueue") pending.push(typeof c === "string" ? c : "");
      else if (r.operation === "dequeue") pending.shift();
      else if (r.operation === "remove") { const i = pending.indexOf(c); if (i >= 0) pending.splice(i, 1); }
      else if (r.operation === "popAll") pending.length = 0;
      continue;
    }
    let content = null;
    if (r.type === "user" && !r.isSidechain && fromChannel(r.origin)) content = r.message && r.message.content;
    else if (r.type === "attachment") {   // a message that arrived mid-turn is a queued_command attachment, with no user row
      const a = r.attachment;
      if (a && a.type === "queued_command" && fromChannel(a.origin)) content = a.prompt;
    }
    if (content === null || content === undefined) continue;
    const m = [...textOf(content).matchAll(TAG)].pop();   // a row can hold several tags: the newest is the last
    if (!m) continue;
    text = Array.from(m[2].trim()).slice(0, READ_MAX).join("");
    const id = MID.exec(m[1]);
    mid = id ? id[1] : null;
  }
  if (text === null && hit) ({ text, mid } = hit.info);
  const info = { text, mid, queued: pending.filter((c) => c.includes(`<channel source="${CHANNEL}"`)).length };
  cache.set(file, { key, info });
  return info;
}

// The file's object. prev: the file as it is now, or null. now: epoch seconds.
function compute(snap, info, prev, now) {
  const { state, reason } = classify(snap);
  const since = prev && prev.state === state && typeof prev.since === "string" ? prev.since : iso(now);
  let { text, mid } = info;
  if (text === null && prev) {   // nothing cached (engine restart) and none in the tail: the file's own last read
    text = prev.last_read_text ?? null;
    mid = prev.last_read_message_id ?? null;
  }
  const lead = leadRow(snap);
  return { at: iso(now), state, since, tool: null, queued: info.queued, last_read_text: text, last_read_message_id: mid,
    holder: Boolean(lead) && lead.mcp_discord === "connected", reason, window: "claude" };
}

// Atomic: a temp file beside it, unique to this process, then rename.
function write(file, obj) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  try {
    fs.writeFileSync(tmp, JSON.stringify(obj));
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

function readPrev(file) {
  try {
    const d = JSON.parse(fs.readFileSync(file, "utf8"));
    return d && typeof d === "object" && !Array.isArray(d) ? d : null;
  } catch (_) { return null; }
}

// Same base as board/tc_env.py discord_dir.
const discordDir = (project) =>
  path.join(process.env.TC_STATE || path.join(process.env.HOME || "", ".local/state/agent-board"), "discord", project);

// One write per watchdog tick (`at` changes on each), only for a project whose bridge.json exists.
function tick(ctx, snap, now) {
  const dir = discordDir(ctx.project);
  if (!fs.existsSync(path.join(dir, "bridge.json"))) return;
  const cache = ctx._leadState || (ctx._leadState = new Map());
  const lead = leadRow(snap);
  const file = path.join(dir, "lead-state.json");
  write(file, compute(snap, transcriptInfo(lead && lead.transcript, cache), readPrev(file), now));
}

module.exports = { iso, classify, transcriptInfo, compute, write, tick };
