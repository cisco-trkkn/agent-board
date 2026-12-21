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
const head = (row) => `${row.subject}: ${oneLine(row.question)}`;

function card(cardId, row) {
  const body = row.evidence ? `${head(row)}\n${row.evidence}` : head(row);
  const buttons = optionsOf(row).slice(0, 25).map((o, i) => ({ label: cut(o, 80), style: 2, custom_id: `ab:desk:q${row.id}:opt:${i}` }));
  return { id: cardId, type: "question", text: cut(body, TEXT_MAX), buttons };
}

// The state of a closed row in one line; null while it is open. A withdrawal after an answer wins.
function closedLine(row) {
  if (row.withdrawn_at !== null && row.withdrawn_at !== undefined) return `withdrawn: ${row.withdrawn_reason || "no reason given"}`;
  if (row.answered_at !== null && row.answered_at !== undefined) return `answered ${row.answer} at ${hm(row.answered_at)}Z by ${row.answered_by || "you"}`;
  return null;
}

function closed(cardId, row) {
  return { id: cardId, type: "question", edit: true, text: `${cut(head(row), TEXT_MAX - 200)}\n${closedLine(row)}`, buttons: [] };
}

// items: [{row, buttons: [{label, style, custom_id}] | null}], oldest first. -> the needs_you outbox op
function needsYou(items) {
  if (!items.length) return { op: "needs_you", text: "Nothing needs you", rows: [] };
  const lines = [`Needs you (${items.length})`];
  let used = lines[0].length;
  const rows = [];
  let shown = 0;
  for (const it of items) {
    const n = shown + 1;
    const link = it.row.card ? ` {{${it.row.card}}}` : "";
    const ln = `${n}. ${cut(oneLine(it.row.subject), 40)}: ${cut(oneLine(it.row.question), SHORT)} · <t:${Math.floor(it.row.asked_at)}:R>${link}`;
    const cost = ln.length + 1 + (link ? LINK_LEN - link.length : 0);
    if (used + cost > BUDGET - MORE_ROOM) break;
    lines.push(ln);
    used += cost;
    shown = n;
    if (it.buttons && it.buttons.length && rows.length < BUTTON_ROWS) {
      rows.push(it.buttons.slice(0, 5).map((b) => ({ label: cut(`${n}. ${b.label}`, 80), style: b.style, custom_id: b.custom_id })));
    }
  }
  if (shown < items.length) {
    const next = items[shown].row;
    lines.push(`+${items.length - shown} more${next.card ? ` {{${next.card}}}` : ""}`);
  }
  return { op: "needs_you", text: lines.join("\n"), rows };
}

// One mention for a burst of new open rows (an outbox post: no desk card pings).
function ping(rows) {
  const t = rows.length === 1
    ? `new question: ${cut(oneLine(rows[0].subject), 40)}: ${cut(oneLine(rows[0].question), SHORT)} (see Needs you, pinned)`
    : `${rows.length} new questions (see Needs you, pinned)`;
  return { op: "post", text: t, tier: "decision", mention_user: true };
}

module.exports = { card, closed, closedLine, needsYou, ping, TEXT_MAX, BUDGET, LINK_LEN };
