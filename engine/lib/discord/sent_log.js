"use strict";
// The sent-text log (S4 a): one JSON line per message sent to Discord, never the text itself. Same file and fields as
// board/discord_shape.py log_sent: <TC_STATE or $HOME/.local/state/agent-board>/discord/sent.jsonl (AB_SENT_LOG overrides),
// {ts, path, writer, length, hash, headline, passed, refusals, forced}; rotated to sent.jsonl.1 at rules.sent_log_max_bytes.
// logSent never throws: a failed write loses one line, never a post.
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { RULES, clip, len } = require("./shape");

const textHash = (text) => crypto.createHash("sha1").update(String(text === undefined || text === null ? "" : text), "utf8").digest("hex").slice(0, 12);

function sentLogPath() {
  if (process.env.AB_SENT_LOG) return process.env.AB_SENT_LOG;
  const base = process.env.TC_STATE || path.join(process.env.HOME || os.homedir(), ".local/state/agent-board");
  return path.join(base, "discord", "sent.jsonl");
}

// via: engine | board | bridge | reply
function logSent({ via, writer, text, passed, refusals = 0, forced = false, now = Date.now() }) {
  try {
    const f = sentLogPath();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    try { if (fs.statSync(f).size >= RULES.sent_log_max_bytes) fs.renameSync(f, `${f}.1`); } catch (_) { /* no file yet */ }
    const t = String(text === undefined || text === null ? "" : text);
    const head = (t.split("\n").find((l) => l.trim()) || "").trim();
    const row = { ts: new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z"), path: via, writer: String(writer), length: len(t),
      hash: textHash(t), headline: clip(head, 120)[0], passed: !!passed, refusals: Number(refusals) || 0, forced: !!forced };
    fs.appendFileSync(f, `${JSON.stringify(row)}\n`);
  } catch (_) { /* never fails a send */ }
}

module.exports = { logSent, sentLogPath, textHash };
