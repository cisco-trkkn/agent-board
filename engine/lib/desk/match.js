"use strict";
// The desk's first step (desk spec §2 step 1): a leading command word, or an exact option word in a reply to a
// question card, maps straight to an action. Pure: no database, no clock.
const path = require("node:path");
const paths = require("../engine/paths");

const SPEC_PATH = /^docs\/superpowers\/specs\/[A-Za-z0-9][A-Za-z0-9._-]*\.md(#part-[0-9]+)?$/;
const SPEC_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*(#part-[0-9]+)?$/;

// A user's spec argument -> the one known spec id it names (the id itself, its slug, or its file name with or without
// .md), else null. Message text never reaches an action unless it resolves to a known id.
function resolveSpec(arg, ids) {
  if (typeof arg !== "string" || !arg) return null;
  if (ids.includes(arg)) return arg;
  const hits = ids.filter((id) => {
    const file = path.basename(String(id).split("#")[0]);
    const frag = String(id).includes("#") ? `#${String(id).split("#")[1]}` : "";
    return paths.specSlug(id) === arg || `${file}${frag}` === arg || `${file.replace(/\.md$/, "")}${frag}` === arg;
  });
  return hits.length === 1 ? hits[0] : null;
}

// `enqueue`'s argument: a spec path, or a bare file name that becomes one. Else null.
function specPath(arg) {
  if (typeof arg !== "string") return null;
  if (SPEC_PATH.test(arg)) return arg;
  if (!SPEC_NAME.test(arg)) return null;
  const [file, frag] = arg.split("#");
  const p = `docs/superpowers/specs/${file.endsWith(".md") ? file : `${file}.md`}${frag ? `#${frag}` : ""}`;
  return SPEC_PATH.test(p) ? p : null;
}

// The question card's option that `text` is, in any case: the card's own spelling, else undefined.
function optionWord(card, text) {
  if (!card || card.type !== "question") return undefined;
  const t = String(text === undefined || text === null ? "" : text).trim().toLowerCase();
  return String(card.options || "").split("|").filter(Boolean).find((o) => o.toLowerCase() === t);
}

// text: the message; ctx: {specs: [known spec ids], replyCard: the desk_cards row the message replies to, or null}.
// -> {action, args} | {error: "<reply text>"} | null (not a command: the model reads it).
function match(text, ctx = {}) {
  const t = String(text === undefined || text === null ? "" : text).trim();
  if (!t) return null;
  const card = ctx.replyCard;
  const hit = card && card.used_at === null ? optionWord(card, t) : undefined;
  if (hit) return { action: "answer", args: { spec: card.spec, option: hit } };
  const m = /^(\S+)(?:\s+([\s\S]*))?$/.exec(t);
  const word = m[1].toLowerCase();
  const rest = (m[2] || "").trim();
  const parts = rest ? rest.split(/\s+/) : [];
  const ids = ctx.specs || [];
  const one = (action, extra = {}) => {
    const id = resolveSpec(parts[0], ids);
    return id ? { action, args: { spec: id, ...extra } } : { error: `no spec ${parts[0]}; try status` };
  };
  switch (word) {
    case "status": case "queue": case "pause": case "resume":
      return parts.length ? null : { action: word, args: {} };
    case "events": case "why": case "skip":
      return parts.length === 1 ? one(word) : null;
    case "reorder":
      return parts.length === 2 && /^[1-9][0-9]{0,3}$/.test(parts[1]) ? one("reorder", { position: Number(parts[1]) }) : null;
    case "answer":
      return parts.length === 2 ? one("answer", { option: parts[1].toLowerCase() }) : null;
    case "enqueue": {
      if (parts.length !== 1) return null;
      const p = specPath(parts[0]);
      return p ? { action: "enqueue", args: { spec: p } } : { error: `not a spec path: ${parts[0]}` };
    }
    case "idea": return rest ? { action: "idea", args: { text: rest.slice(0, 1000) } } : null;
    case "lead": return rest ? { action: "lead", args: { ask: rest.slice(0, 2000) } } : null;
    default: return null;
  }
}

module.exports = { match, optionWord, resolveSpec, specPath, SPEC_PATH };
