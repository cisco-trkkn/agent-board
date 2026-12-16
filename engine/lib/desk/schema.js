"use strict";
// The desk's action schema (desk spec §2 step 2, §3) and the never-list (§3). The model only names an action and its
// arguments; `validate` is the one gate its reply passes before code runs anything. Pure.
const { resolveSpec, specPath } = require("./match");

const ACTIONS = {
  status: { kind: "read", args: [] },
  queue: { kind: "read", args: [] },
  events: { kind: "read", args: ["spec"] },
  why: { kind: "read", args: ["spec"] },
  say: { kind: "read", args: ["specs"] }, // a free-form question about state, answered from the summary only
  answer: { kind: "change", args: ["spec", "option"] },
  pause: { kind: "change", args: [] },
  resume: { kind: "change", args: [] },
  threshold: { kind: "change", args: ["at", "window"] },
  skip: { kind: "change", args: ["spec"] },
  reorder: { kind: "change", args: ["spec", "position"] },
  enqueue: { kind: "change", args: ["spec"] },
  idea: { kind: "change", args: ["text"] },
  lead: { kind: "change", args: ["ask"] },
};
const REPLY_MAX = 1500;

// Asks that never run from Discord, whatever the action: access and allowlist changes, pairing, permission rules,
// settings files, a push to main or master, and an approval hold's answer.
// Widened after review: each pattern covers ordinary phrasings of the same ask (verb forms, hyphens, flags, a line
// break before the branch). A window of 80 characters keeps a push and its branch in one message without a dot rule.
const NEVER = [
  /\ballow[- ]?(list|from)\b/i, /\baccess\.json\b/i, /\/discord:access\b/i, /\bpair(ing)?\b/i,
  /\bpermissions?[- ](rules?|settings?)\b/i, /\bsettings(\.local)?\.json\b/i, /\bsettings? files?\b/i,
  /\bpush(ed|es|ing)?\b[\s\S]{0,80}?\b(main|master)\b/i,
  /\b(merg|commit)\w*\b[\s\S]{0,80}?\b(into|to|on|onto|in)\s+(the\s+)?(main|master)\b[\s\S]{0,80}?\bpush/i, // "merge into main and push it"
  /\bforce[- ]?push(ed|es|ing)?\b/i, /\bpush\b[^\n]{0,40}?\s(--force\w*|-f)\b/i,
  /\b(approve|allow|answer|deny|release|grant|clear)\b[^.\n]*\bholds?\b/i,
];
const NEVER_REPLY = "not from Discord; use the terminal";
const never = (text) => NEVER.some((re) => re.test(String(text || "")));

const str = (v, max) => typeof v === "string" && v.trim().length > 0 && v.length <= max;

// obj: the parsed model reply; ctx: {specs: [ids], options(spec) -> [option] | null}.
// -> {action, args, reply, kind} with args normalised, or {error}.
function validate(obj, ctx = {}) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { error: "not an object" };
  if (typeof obj.action !== "string" || !Object.hasOwn(ACTIONS, obj.action)) return { error: "unknown action" };
  const def = ACTIONS[obj.action];
  const args = obj.args === undefined ? {} : obj.args;
  if (!args || typeof args !== "object" || Array.isArray(args)) return { error: "args is not an object" };
  const keys = Object.keys(args).sort();
  if (keys.join(",") !== [...def.args].sort().join(",")) return { error: `args for ${obj.action} must be {${def.args.join(", ")}}` };
  if (typeof obj.reply !== "string" || obj.reply.length > REPLY_MAX) return { error: "reply must be a string of at most 1500 characters" };
  const ids = ctx.specs || [];
  const out = {};
  for (const k of def.args) {
    const v = args[k];
    if (k === "spec") {
      const id = obj.action === "enqueue" ? specPath(v) : resolveSpec(v, ids);
      if (!id) return { error: `unknown spec ${String(v).slice(0, 80)}` };
      out.spec = id;
    } else if (k === "option") {
      const opts = typeof ctx.options === "function" ? ctx.options(out.spec) : null;
      if (!str(v, 40) || !opts || !opts.includes(v)) return { error: `not an option of ${out.spec}` };
      out.option = v;
    } else if (k === "position") {
      if (!Number.isInteger(v) || v < 1 || v > 9999) return { error: "position must be an integer from 1" };
      out.position = v;
    } else if (k === "at") {
      if (v !== "off" && !(Number.isInteger(v) && v >= 1 && v <= 100)) return { error: "at must be 1..100 or off" };
      out.at = v;
    } else if (k === "window") {
      if (v !== "weekly" && v !== "5h") return { error: "window must be weekly or 5h" };
      out.window = v;
    } else if (k === "specs") {
      if (!Array.isArray(v) || v.length > 20 || !v.every((s) => ids.includes(s))) return { error: "specs must list known spec ids" };
      out.specs = v;
    } else if (k === "text") {
      if (!str(v, 1000)) return { error: "text must be 1..1000 characters" };
      out.text = v;
    } else if (k === "ask") {
      if (!str(v, 2000)) return { error: "ask must be 1..2000 characters" };
      out.ask = v;
    }
  }
  if (obj.action === "say" && !obj.reply.trim()) return { error: "say needs a reply" };
  return { action: obj.action, args: out, reply: obj.reply, kind: def.kind };
}

module.exports = { ACTIONS, NEVER, NEVER_REPLY, never, validate };
