"use strict";
// The engine's writer into a project's Discord outbox (S4 b): the same file shape as board/discord_feed.py outbox_write,
// <base>/discord/<project>/outbox/<13-digit ms>-<8 hex>.json, written to a .tmp name and renamed so the bridge never
// reads half a file. base: TC_STATE, else ~/.local/state/agent-board (paths.js deskOn's rule).
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const base = () => process.env.TC_STATE || path.join(process.env.HOME || os.homedir(), ".local/state/agent-board");
const dirOf = (project) => path.join(base(), "discord", project, "outbox");

function write(project, op) {
  const dir = dirOf(project);
  fs.mkdirSync(dir, { recursive: true });
  const name = `${String(Date.now()).padStart(13, "0")}-${crypto.randomBytes(4).toString("hex")}.json`;
  const tmp = path.join(dir, `${name}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(op));
  fs.renameSync(tmp, path.join(dir, name));
  return path.join(dir, name);
}

module.exports = { write, dirOf };
