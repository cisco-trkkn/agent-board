"use strict";
// Confirm passes (desk spec §5): the Confirm card of a state-changing action carries a one-time pass bound to the hash
// of {action, args}, good for PASS_S seconds from the card and used once.
const crypto = require("node:crypto");

const PASS_S = 600;
const EXPIRED = "expired; ask again";

// Stable JSON: object keys sorted, so the same action and args always hash the same.
function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  return JSON.stringify(v === undefined ? null : v);
}
const hashOf = (action, args) => crypto.createHash("sha256").update(canon({ action, args: args || {} })).digest("hex");
// The 12 hex digits a Confirm or Cancel button carries in its custom id.
const tag = (hash) => String(hash).slice(0, 12);

// card: a desk_cards row; tapTag: the 12 hex of the tapped button; now: seconds. Null when the pass is good, else the reply.
function check(card, tapTag, now) {
  if (!card || card.type !== "confirm") return EXPIRED;
  if (card.used_at !== null && card.used_at !== undefined) return EXPIRED;
  if (!(now <= card.expires_at)) return EXPIRED;
  let args;
  try { args = JSON.parse(card.args); } catch (_) { return EXPIRED; }
  const h = hashOf(card.action, args);
  if (h !== card.hash || tag(h) !== tapTag) return EXPIRED;
  return null;
}

module.exports = { PASS_S, EXPIRED, canon, hashOf, tag, check };
