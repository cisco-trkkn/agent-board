"use strict";
// One Discord message shape (spec docs/superpowers/specs/2026-12-15-s4-a-discord-formatter-design.md). The rules live in
// config/discord-shape/rules.json; board/discord_shape.py implements the same functions, and both pass every case of
// config/discord-shape/examples.json. Lengths count code points (Python len), never UTF-16 units. Pure, no I/O.
// format(fields) -> {body, thread_parts, files: [{name, text}]}: an automatic post from kind/subject/outcome/ask/bullets/command/detail.
// fit(text, kind) -> the same: free text an automatic producer already has, in shape (following lines as bullets; overflow to
// the detail file, never cut).
// check(text, {caps, files}) -> {ok, problems: [{code, message}]}: the structural reply check (caps "reply" or "post").
// split(text, n) -> parts of at most n code points, at line boundaries, code fences closed and reopened across parts.
// spill(text, limit) -> {body, overflow}: the last hop; a text over the limit keeps its first part and the whole text overflows.
const path = require("node:path");
const RULES = require(path.join(__dirname, "..", "..", "..", "config", "discord-shape", "rules.json"));

const ICONS = Object.values(RULES.icons);
const cps = (s) => Array.from(String(s));
const len = (s) => cps(s).length;
const flat = (s) => String(s === undefined || s === null ? "" : s).replace(/\s+/g, " ").trim();
const BULLET_RE = /^\s*(?:[•*-]|\d{1,2}[.)])\s+/;
const FENCE_RE = /^\s*```/;
const hasIcon = (line) => ICONS.some((i) => line.startsWith(i));

// s within n code points: [s, false]; else [the words that fit + "…", true].
function clip(s, n) {
  const a = cps(s);
  if (a.length <= n) return [s, false];
  let cut = n - 1;
  const sp = a.slice(0, cut).lastIndexOf(" ");
  if (sp > n / 2) cut = sp;
  return [a.slice(0, cut).join("").trimEnd() + "…", true];
}

function split(text, n) {
  const parts = [];
  let cur = [];
  let open = false; // inside a code fence at the end of cur
  const size = () => len(cur.join("\n"));
  const flush = () => {
    parts.push([...cur, ...(open ? ["```"] : [])].join("\n"));
    cur = open ? ["```"] : [];
  };
  for (const line of String(text).split("\n")) {
    const a = cps(line);
    const pieces = [];
    for (let i = 0; i < a.length || i === 0; i += n - 8) pieces.push(a.slice(i, i + n - 8).join(""));
    pieces.forEach((piece, k) => {
      if (cur.length && size() + 1 + len(piece) > n - 4) flush();
      cur.push(piece);
      if (FENCE_RE.test(piece)) open = !open;
      if (k < pieces.length - 1) flush(); // a hard-split line: each piece but the last ends its part
    });
  }
  if (cur.length && !(cur.length === 1 && cur[0] === "```" && parts.length)) parts.push(cur.join("\n"));
  return parts;
}

function check(text, opts = {}) {
  const caps = RULES[opts.caps === "post" ? "post" : "reply"];
  const files = Array.isArray(opts.files) && opts.files.length > 0;
  const t = String(text === undefined || text === null ? "" : text).replace(/\r\n/g, "\n").replace(/\s+$/, "");
  const problems = [];
  const add = (code, message) => problems.push({ code, message });
  if (!t.trim()) {
    if (!files) add("empty", "the reply is empty: write line 1 (icon, subject, outcome)");
    return { ok: problems.length === 0, problems };
  }
  const lines = t.split("\n");
  const nonblank = lines.filter((l) => l.trim());
  if (nonblank.length <= RULES.reply.short_max_lines && len(t) <= RULES.reply.short_max_chars) return { ok: true, problems };
  // code blocks: at most one, holding one command line
  const blocks = [];
  let inCode = null;
  const prose = []; // [line number (1-based), text] outside code blocks
  lines.forEach((l, i) => {
    if (FENCE_RE.test(l)) {
      if (inCode) { blocks.push(inCode); inCode = null; } else inCode = { at: i + 1, lines: [] };
      return;
    }
    if (inCode) { if (l.trim()) inCode.lines.push(l); return; }
    prose.push([i + 1, l]);
  });
  const first = nonblank[0].trim();
  if (!hasIcon(first)) add("icon", `line 1 must start with a kind icon (${RULES.icons.needs_you} needs you, ${RULES.icons.done} done, ${RULES.icons.failed} failed, ${RULES.icons.info} info), then the subject and the outcome`);
  if (first.startsWith(RULES.icons.needs_you) && !(nonblank[1] || "").trim().startsWith("**")) add("ask", "line 2 must say in bold what you need from the user (**…**)");
  const total = len(t);
  if (total > caps.max_chars) add("length", `${total} characters, the cap is ${caps.max_chars}: move the detail into a .md file and attach it with files`);
  const bullets = prose.filter(([, l]) => BULLET_RE.test(l)).length;
  if (bullets > caps.max_bullets) add("bullets", `${bullets} bullets, the cap is ${caps.max_bullets}: keep the ${caps.max_bullets} that matter, move the rest into an attached .md file`);
  let para = null;
  const paras = [];
  for (const [n, l] of prose) {
    if (!l.trim() || BULLET_RE.test(l)) { para = null; continue; }
    if (!para) { para = { at: n, lines: 0 }; paras.push(para); }
    para.lines += Math.max(1, Math.ceil(len(l) / RULES.wrap_chars));
  }
  for (const p of paras) if (p.lines > caps.max_paragraph_lines) add("paragraph", `the paragraph at line ${p.at} runs ${p.lines} lines, the cap is ${caps.max_paragraph_lines}: split it into bullets or move it into an attached .md file`);
  const shown = prose.filter(([, l]) => l.trim()).length + blocks.length;
  if (shown > caps.max_lines) add("lines", `${shown} lines, the cap is ${caps.max_lines}: move the detail into an attached .md file`);
  if (inCode) add("code_open", `the code block at line ${inCode.at} is not closed`);
  const longCode = blocks.find((b) => b.lines.length > 1);
  if (blocks.length > 1 || longCode) {
    const b = longCode || blocks[1];
    add("code", `the code block at line ${b.at} holds ${b.lines.length} lines (${blocks.length} blocks): only one single-line command may be in a code block; move the rest into an attached .md file`);
  }
  return { ok: problems.length === 0, problems };
}

function format(fields = {}) {
  const P = RULES.post;
  const icon = RULES.icons[fields.kind] || RULES.icons.info;
  const subject = flat(fields.subject);
  const outcome = flat(fields.outcome);
  const full = []; // full texts of clipped lines, first in the detail
  let head = `${icon} ${subject && outcome ? `${subject}: ${outcome}` : subject || outcome}`;
  let over;
  [head, over] = clip(head, P.max_head_chars);
  if (over) full.push(outcome);
  const lines = [head];
  const askText = flat(fields.ask) || (fields.kind === "needs_you" ? RULES.default_ask : ""); // a needs-you post always says what it needs
  if (askText) {
    const [a, o] = clip(askText, P.max_head_chars - 4);
    if (o) full.push(askText);
    lines.push(`**${a}**`);
  }
  const all = (Array.isArray(fields.bullets) ? fields.bullets : []).map(flat).filter(Boolean);
  const shown = [];
  const moved = all.slice(P.max_bullets);
  for (const b of all.slice(0, P.max_bullets)) {
    const [c, o] = clip(b, P.max_bullet_chars);
    if (o) full.push(b);
    shown.push(c);
  }
  let command = [];
  const cmd = String(fields.command === undefined || fields.command === null ? "" : fields.command).trim();
  if (cmd) {
    if (cmd.includes("\n") || len(cmd) > P.max_command_chars || cmd.includes("```")) full.push(cmd);
    else command = ["```", cmd, "```"];
  }
  const given = String(fields.detail === undefined || fields.detail === null ? "" : fields.detail).trim();
  const build = (withDetail) => [...lines, ...shown.map((b) => RULES.bullet + b), ...command, ...(withDetail ? [RULES.detail_line] : [])].join("\n");
  const detailOf = () => [...full, ...moved.map((b) => RULES.bullet + b), ...(given ? [given] : [])].join("\n");
  const hasDetail = () => full.length > 0 || moved.length > 0 || !!given;
  while (shown.length && len(build(hasDetail())) > P.max_chars) moved.unshift(shown.pop());
  const body = build(hasDetail());
  if (!hasDetail()) return { body, thread_parts: [], files: [] };
  const detail = detailOf();
  return { body, thread_parts: split(detail, RULES.part_chars), files: [{ name: RULES.detail_name, text: `${detail}\n` }] };
}

function fit(text, kind) {
  const t = String(text === undefined || text === null ? "" : text).replace(/\r\n/g, "\n").trim();
  const icon = RULES.icons[kind] || RULES.icons.info;
  const shaped = hasIcon(t) ? t : `${icon} ${t}`;
  if (check(shaped, { caps: "post" }).ok) return { body: shaped, thread_parts: [], files: [] };
  const all = t.split("\n");
  const known = ICONS.find((i) => all[0].startsWith(i));
  const k = known ? Object.keys(RULES.icons).find((x) => RULES.icons[x] === known) : kind;
  let outcome = known ? all[0].slice(known.length).trim() : all[0];
  // the following lines become bullets (format moves only the overflow); from a code block on they are detail
  const rest = all.slice(1);
  const fence = rest.findIndex((l) => FENCE_RE.test(l));
  const lines = (fence < 0 ? rest : rest.slice(0, fence)).map((l) => l.trim()).filter(Boolean);
  let ask = "";
  const bold = /^\*\*([^*]+)\*\*$/.exec(lines[0] || "");
  if (bold) { ask = bold[1]; lines.shift(); }
  const listed = BULLET_RE.test(outcome); // no headline: line 1 is the first item of the list
  if (listed) lines.unshift(outcome);
  const bullets = lines.map((l) => l.replace(/^[•*-]\s+/, "")); // numbers stay: a reply may name them
  if (listed) outcome = `${bullets.length} lines`;
  return format({ kind: k, outcome, ask, bullets, detail: fence < 0 ? "" : rest.slice(fence).join("\n") });
}

function spill(text, limit = RULES.hard_max) {
  const t = String(text === undefined || text === null ? "" : text);
  if (len(t) <= limit) return { body: t, overflow: null };
  const first = split(t, limit - len(RULES.spill_line) - 1)[0];
  return { body: `${first}\n${RULES.spill_line}`, overflow: t };
}

module.exports = { RULES, format, fit, check, split, spill, clip, len };
