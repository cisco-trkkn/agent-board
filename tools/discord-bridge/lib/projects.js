'use strict';
// Which project a Discord channel belongs to. withChannel(root, channel) -> the names of the project folders under `root`
// (the discord/ folder) whose bridge.json `channel` is that id. Read from disk at every call: a project added by
// /new-project counts at once. More than one name is the caller's to refuse, never to pick from.
const fs = require('node:fs');
const path = require('node:path');

const PROJECT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/; // board/discord_views.py PROJECT_RE: no folder starting with "_"

function withChannel(root, channel) {
  const id = String(channel ?? '');
  if (!id) return [];
  let names;
  try { names = fs.readdirSync(root); } catch { return []; }
  return names.filter((n) => PROJECT_RE.test(n)).sort().filter((n) => {
    try { return String(JSON.parse(fs.readFileSync(path.join(root, n, 'bridge.json'), 'utf8')).channel ?? '') === id; } catch { return false; }
  });
}

module.exports = { withChannel };
