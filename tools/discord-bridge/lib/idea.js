'use strict';
// Idea threads (spec docs/superpowers/specs/2026-12-22-s3b-threads-design.md §4): the key shape, and the file that lists
// the idea threads' ids, by which the lead's Discord plugin drops their messages. Only the bridge writes it.
const fs = require('node:fs');
const path = require('node:path');

const KEY_RE = /^idea:[a-z0-9][a-z0-9-]{0,29}$/; // engine/lib/threads/store.js KEY_RE (a test compares them)

const file = (dir) => path.join(dir, 'idea-threads.json');

// threads: st.threads, key -> Discord thread id; the file is {id: key} for the idea keys. Atomic: write .tmp then rename.
function write(dir, threads) {
  const ids = Object.fromEntries(Object.entries(threads || {}).filter(([key]) => KEY_RE.test(key)).map(([key, id]) => [id, key]));
  const tmp = `${file(dir)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(ids));
  fs.renameSync(tmp, file(dir));
}

// The idea key of the thread with this channel id, or null.
function keyOf(st, channelId) {
  return Object.keys(st.threads || {}).find((key) => KEY_RE.test(key) && st.threads[key] === String(channelId)) ?? null;
}

module.exports = { KEY_RE, file, write, keyOf };
