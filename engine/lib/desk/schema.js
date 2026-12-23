"use strict";
// The desk's actions (desk spec §3), each a read, a change or direct (run at once: its text is only stored), and the
// never-list (§3). Pure.
const ACTIONS = {
  status: { kind: "read" },
  queue: { kind: "read" },
  events: { kind: "read" },
  why: { kind: "read" },
  answer: { kind: "change" },
  pause: { kind: "change" },
  resume: { kind: "change" },
  threshold: { kind: "change" },
  skip: { kind: "change" },
  reorder: { kind: "change" },
  enqueue: { kind: "change" },
  idea: { kind: "direct" },
  think: { kind: "direct" },
};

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

module.exports = { ACTIONS, NEVER, NEVER_REPLY, never };
