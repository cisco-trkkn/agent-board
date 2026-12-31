"use strict";
// The question table's texts (S4 b spec): the full card of a row the board or the lead asked, the line a closed row's card
// ends with (also the honest reply to a tap on it), the pinned "Needs you" op and the burst ping. Pure. Plain strings until
// S4 a's formatter is merged.
const TEXT_MAX = 1900; // one Discord message with room for the bridge's cut marker
const BUDGET = 1800; // the pinned card's text, each {{c<n>}} jump-link token counted as LINK_LEN
const LINK_LEN = 100;
const MORE_ROOM = 120; // kept for the "+N more" line
const BUTTON_ROWS = 4; // Discord allows 5 action rows; one is kept free
const SHORT = 80;
const cut = (s, n) => { const t = String(s ?? ""); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const hm = (t) => new Date(t * 1000).toISOString().slice(11, 16);
const optionsOf = (row) => String(row.options || "").split("|").filter(Boolean);
// the words a source shows for its options (which may hold no space); the stored answer stays the option
const LABELS = { memory: { a: "A is right", b: "B is right", both: "Both are true" } };
const labelOf = (source, option) => LABELS[source]?.[option] ?? option;
const head = (row) => `${row.subject}: ${oneLine(row.question)}`;

function card(cardId, row) {
  const body = row.evidence ? `${head(row)}\n${row.evidence}` : head(row);
  const buttons = optionsOf(row).slice(0, 25).map((o, i) => ({ label: cut(labelOf(row.source, o), 80), style: 2, custom_id: `ab:desk:q${row.id}:opt:${i}` }));
  return { id: cardId, type: "question", text: cut(body, TEXT_MAX), buttons };
}

// The state of a closed row in one line; null while it is open. A withdrawal after an answer wins.
function closedLine(row) {
  if (row.withdrawn_at !== null && row.withdrawn_at !== undefined) return `withdrawn: ${row.withdrawn_reason || "no reason given"}`;
  if (row.answered_at !== null && row.answered_at !== undefined) return `answered ${labelOf(row.source, row.answer)} at ${hm(row.answered_at)}Z by ${row.answered_by || "you"}`;
  return null;
}

function closed(cardId, row) {
  return { id: cardId, type: "question", edit: true, text: `${cut(head(row), TEXT_MAX - 200)}\n${closedLine(row)}`, buttons: [] };
}

// The characters a text takes once posted, each {{c<n>}} jump-link token counted as LINK_LEN.
const textLength = (s) => s.replace(/\{\{c[0-9]+\}\}/g, "x".repeat(LINK_LEN)).length;

// A hold's question is `<tool>: <command or path>` (engine/hold.js). Its line says what approving does. A file tool's
// path loses its worktree or repo prefix, so the file and the rule's reason survive the cut; a command is shown as
// written, because `rm -rf <repo>/` without the prefix would name no target.
const WORKTREE = /^~?\/.*?\/\.claude\/worktrees\/[^/]+\//;
const VERBS = { Write: "write to", Edit: "edit of", MultiEdit: "edit of", NotebookEdit: "edit of" };
const reason = (rule) => {
  const id = String(rule).split(":")[0];
  const words = { write_outside: "outside the worktree", improve_protected: "protected file", config: "config hold" };
  return words[id] || id.replace(/_/g, " ");
};

// A path of at most `n` characters: whole, else `…/` and its longest tail that fits. The file name is never cut.
function shortPath(p, n) {
  if (p.length <= n || !p.includes("/")) return p;
  const parts = p.split("/");
  let tail = parts.pop();
  while (parts.length && tail.length + parts.at(-1).length + 3 <= n) tail = `${parts.pop()}/${tail}`;
  return `…/${tail}`;
}

// -> the line's text for a hold row, or null when its question is not `<tool>: <what>`
function holdAsk({ row, rule, repo }) {
  const m = /^([^\s:]+): (.*)$/.exec(oneLine(row.question));
  if (!m) return null;
  const [, tool, what] = m;
  const file = VERBS[tool];
  let bare = what;
  if (file) {
    bare = what.replace(WORKTREE, "");
    if (repo && bare.startsWith(`${repo}/`)) bare = bare.slice(repo.length + 1);
  }
  const why = rule ? ` (${reason(rule)})` : "";
  const verb = file ? `approve ${file} ` : tool === "Bash" ? "approve " : `approve ${tool}: `;
  const room = SHORT - verb.length - why.length;
  return `${verb}${file ? shortPath(bare, room) : cut(bare, room)}${why}`;
}

// The numbered question lines, from the first, that fit `budget` characters (a newline each), with the buttons of those
// lines. A caller words the "+N more" line for what `shown` leaves out.
function needsLines(items, budget) {
  const lines = [];
  const rows = [];
  let used = 0;
  for (const it of items) {
    const n = lines.length + 1;
    const link = it.row.card ? ` {{${it.row.card}}}` : "";
    const why = (it.row.source === "hold" && holdAsk(it)) || cut(oneLine(it.row.question), SHORT) || `waits on you: ${it.row.source}`;
    const ln = `${n}. ${cut(oneLine(it.row.subject), 40)}: ${why} · <t:${Math.floor(it.row.asked_at)}:R>${link}`;
    const cost = textLength(ln) + 1;
    if (used + cost > budget) break;
    lines.push(ln);
    used += cost;
    if (it.buttons && it.buttons.length && rows.length < BUTTON_ROWS) {
      rows.push(it.buttons.slice(0, 5).map((b) => ({ label: cut(`${n}. ${b.label}`, 80), style: b.style, custom_id: b.custom_id })));
    }
  }
  return { lines, rows, shown: lines.length };
}

// items: [{row, buttons: [{label, style, custom_id}] | null, rule?, repo?}], oldest first; rule and repo shape a hold's
// line. -> the needs_you outbox op
function needsYou(items) {
  if (!items.length) return { op: "needs_you", text: "Nothing needs you", rows: [] };
  const title = `Needs you (${items.length})`;
  const { lines, rows, shown } = needsLines(items, BUDGET - MORE_ROOM - title.length);
  if (shown < items.length) {
    const next = items[shown].row;
    lines.push(`+${items.length - shown} more${next.card ? ` {{${next.card}}}` : ""}`);
  }
  return { op: "needs_you", text: [title, ...lines].join("\n"), rows };
}

// One mention for a burst of new open rows (an outbox post: no desk card pings).
// threadKey: the idea thread the burst's rows belong to; its cards are right there, the pinned board is not.
function ping(rows, threadKey) {
  const t = rows.length === 1
    ? `new question: ${cut(oneLine(rows[0].subject), 40)}: ${cut(oneLine(rows[0].question), SHORT)}`
    : `${rows.length} new questions`;
  return threadKey ? { op: "post", thread_key: threadKey, text: t, tier: "decision", mention_user: true }
    : { op: "post", text: `${t} (see Needs you, pinned)`, tier: "decision", mention_user: true };
}

module.exports = { card, closed, closedLine, needsLines, needsYou, ping, textLength, cut, labelOf, TEXT_MAX, BUDGET, LINK_LEN };
