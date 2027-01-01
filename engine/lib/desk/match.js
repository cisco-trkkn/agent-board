"use strict";
// The desk's first step (desk spec §2 step 1): a leading command word, or an exact option word in a reply to a
// question card, maps straight to an action. Pure: no database, no clock.
const path = require("node:path");
const paths = require("../engine/paths");
const { labelOf } = require("../questions/text");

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

// The question card's option that `text` is, in any case: the card's own spelling, else undefined. `source`, the card's
// question row's, lets a card with no wait take its button's label too; a wait's card takes only the option word.
function optionWord(card, text, source) {
  if (!card || card.type !== "question") return undefined;
  const t = String(text === undefined || text === null ? "" : text).trim().toLowerCase();
  return String(card.options || "").split("|").filter(Boolean).find((o) => o.toLowerCase() === t || (card.wait === null && labelOf(source, o).toLowerCase() === t));
}

// `pause`, `pause until HH:MM`, `pause <n>h|<n>m`, `pause at <1-100>%|off [5h|weekly]`. A shape that starts like one of
// these but is malformed gets the usage reply; any other text after `pause` is not a command (the resident lead's).
const PAUSE_HELP = "usage: pause | pause until HH:MM | pause 2h | pause 30m | pause at 65% [5h|weekly] | pause at off [5h|weekly]";
function pauseWords(parts) {
  if (!parts.length) return { action: "pause", args: {} };
  const p = parts.map((x) => x.toLowerCase());
  if (p[0] === "until") return p.length === 2 && /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(p[1]) ? { action: "pause", args: { until: p[1] } } : { error: PAUSE_HELP };
  if (p[0] === "at") {
    const m = p.length >= 2 && p.length <= 3 ? /^(?:(off)|(100|[1-9][0-9]?)%?)$/.exec(p[1]) : null;
    const window = p.length === 3 ? p[2] : "weekly";
    return m && ["weekly", "5h"].includes(window) ? { action: "threshold", args: { at: m[1] ? "off" : Number(m[2]), window } } : { error: PAUSE_HELP };
  }
  if (/^[0-9]/.test(p[0])) return p.length === 1 && /^[1-9][0-9]{0,3}[hm]$/.test(p[0]) ? { action: "pause", args: { for: p[0] } } : { error: PAUSE_HELP };
  return null;
}

// `idea <text>`, `idea: <text>` or `idea:<text>`, else null. `idea` alone is free text.
function ideaWords(t) {
  const m = /^idea(?::|\s)\s*([\s\S]*)$/i.exec(t);
  return m && m[1] ? { action: "idea", args: { text: m[1].slice(0, 1000) } } : null;
}

// A message in an idea thread that the engine takes itself: `park`, `reopen` or `status` as the whole message, or an
// idea to file. null for anything else: it is the thinker's.
function threadWord(text) {
  const t = String(text === undefined || text === null ? "" : text).trim();
  const word = t.toLowerCase();
  return ["park", "reopen", "status"].includes(word) ? { action: word } : ideaWords(t);
}

// text: the message; ctx: {specs: [known spec ids], replyCard: the desk_cards row the message replies to, or null}.
// -> {action, args} | {error: "<reply text>"} | null (not a command: the resident lead's).
function match(text, ctx = {}) {
  const t = String(text === undefined || text === null ? "" : text).trim();
  if (!t) return null;
  const card = ctx.replyCard;
  const hit = card && card.used_at === null ? optionWord(card, t) : undefined;
  if (hit) return { action: "answer", args: { spec: card.spec, option: hit } };
  const idea = ideaWords(t); // before the split: `idea:<text>` is one word
  if (idea) return idea;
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
    case "status": case "queue": case "resume":
      return parts.length ? null : { action: word, args: {} };
    case "pause": return pauseWords(parts);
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
    case "think": return rest ? { action: "think", args: { text: rest.slice(0, 4000) } } : null;
    default: return null;
  }
}

module.exports = { match, threadWord, optionWord, resolveSpec, specPath, SPEC_PATH };
