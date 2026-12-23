"use strict";
// What the desk says in a thread or in the home channel (spec S3 b threads §3): an outbox `post`, written after the
// transaction commits. A thread without a Discord id yet gets the op all the same: the bridge resolves the key.
const outbox = require("../questions/outbox");

function say(tctx, key, text, { mention = false, buttons } = {}) {
  const op = { op: "post", ...(key ? { thread_key: key } : {}), text, tier: "progress", mention_user: mention, ...(buttons ? { buttons } : {}) };
  tctx.effects.push(async () => outbox.write(tctx.project, op));
}
const home = (tctx, text) => say(tctx, null, text);

module.exports = { say, home };
