"use strict";
// Desk cards (desk spec §2 Path out): the objects the engine appends to the feed file as `card` lines and the bridge posts.
// Types: reply (text), confirm (action summary, Confirm and Cancel), slot (which idea thread to park), question (a parked wait, one button per option, the
// recommendation and its confidence), lead (on-demand lead started, waiting, done). Pure.
const shape = require("../discord/shape");
const STYLE = { primary: 1, secondary: 2, success: 3, danger: 4 };
// A shaped result -> the card's text, plus files: [{name, text}] only when the shape moved overflow into a detail file.
const shaped = (r) => (r.files && r.files.length ? { text: r.body, files: r.files } : { text: r.body });
const parse = (s) => { if (s && typeof s === "object") return s; try { return JSON.parse(s); } catch (_) { return null; } };

// extra: {react: "💡", react_to: "<message id>"} turns the reply into a reaction on that message.
function reply(id, text, extra = {}) {
  return { id, type: "reply", ...shaped(shape.fit(text, "info")), buttons: [], ...extra };
}

function confirm(id, summary, hashTag) {
  const r = shape.format({ kind: "needs_you", subject: "Confirm", outcome: summary, ask: "Confirm or Cancel below" });
  return { id, type: "confirm", ...shaped(r), buttons: [
    { label: "Confirm", style: STYLE.success, custom_id: `ab:desk:${id}:confirm:${hashTag}` },
    { label: "Cancel", style: STYLE.secondary, custom_id: `ab:desk:${id}:cancel:${hashTag}` },
  ] };
}

// "Which thread should park?" when a slot is needed: one button per active thread, in the order of `titles`.
// threadKey: the thread the card belongs in; without one it is the home channel's.
function slot(id, waiting, titles, threadKey) {
  const r = shape.format({ kind: "needs_you", subject: "Threads", outcome: `${titles.length} are active, "${waiting}" is waiting`,
    ask: "Which one should park?", bullets: titles.map((t) => `"${t}"`) });
  const buttons = titles.map((t, i) => ({ label: t.slice(0, 80), style: STYLE.secondary, custom_id: `ab:desk:${id}:opt:${i}` }));
  return { id, type: "slot", ...shaped(r), buttons, ...(threadKey ? { thread_key: threadKey } : {}) };
}

// The reached-cap question words its two options for the user; the answers stay approve and fail
const CAP_WORDS = { approve: "+50%", fail: "Stop" };
const optionLabel = (wait, option) => (wait.kind === "budget" && wait.step === "core:budget:cap" && CAP_WORDS[option]) || option;

// wait: a waits row. An approval hold (step core:hold:…) gets Approve and Deny, bound to the wait and the call by holdTag
// (actions.holdTag); typed text and option buttons never answer it. Without a tag it has no buttons. `grace` is the line
// of a spec that holds the queue for this wait (engine-hold-grace-wait), or nothing.
function question(id, wait, holdTag, grace) {
  const rec = parse(wait.recommendation) || {};
  const options = String(wait.options || "approve|deny|fail").split("|").filter(Boolean);
  const hold = String(wait.step || "").startsWith("core:hold:");
  const who = String(wait.spec).startsWith("lead:") ? "on-demand lead" : wait.spec;
  const q = String(wait.question === undefined || wait.question === null ? "" : wait.question);
  const nl = q.indexOf("\n");
  // a question that carries its evidence (queue-fixes D13) already ends with the recommendation: that text stays in the detail
  const carried = !!rec.option && q.includes(`I recommend ${rec.option} (${rec.confidence}): `);
  // the grace line goes first: a card over the length cap moves its last bullets to the detail file
  const r = shape.format({ kind: "needs_you", subject: who, outcome: nl < 0 ? q : q.slice(0, nl),
    ask: rec.option ? `I recommend ${rec.option} (${rec.confidence})` : "Pick an option below",
    bullets: [grace, rec.why && !carried ? rec.why : ""], detail: nl < 0 ? "" : q.slice(nl + 1) });
  const buttons = hold ? (holdTag ? [
    { label: "Approve", style: STYLE.success, custom_id: `ab:desk:${id}:hold:approve:${holdTag}` },
    { label: "Deny", style: STYLE.secondary, custom_id: `ab:desk:${id}:hold:deny:${holdTag}` },
  ] : []) : options.slice(0, 25).map((o, i) => ({ label: optionLabel(wait, o).slice(0, 80), style: o === rec.option ? STYLE.success : STYLE.secondary,
    custom_id: `ab:desk:${id}:opt:${i}` }));
  return { id, type: "question", ...shaped(r), buttons };
}

// An answer stored for its turn (engine-keeps-going): the question card's new text, in place (`edit`), with no buttons.
// A resolved card's text: the first line under the icon of its outcome, clipped to the shape's head length, then the
// answered line, never clipped.
function resolved(firstLine, icon, tail) {
  const [head] = shape.clip(String(firstLine).replace(/^⏸/, icon), shape.RULES.post.max_head_chars);
  return `${head}\n${shape.RULES.bullet}${tail}`;
}

// `when` replaces `resumes when <holder> is done` for an answer that waits for no spec (`resumes next`, `resumes after
// the pause`).
function edited(id, firstLine, answer, answeredAt, holder, changeTag, when) {
  const at = new Date(answeredAt * 1000).toISOString().slice(11, 16); // UTC HH:MM
  const tail = `answered ${answer} at ${at}Z; ${when || `resumes when ${holder} is done`}`;
  const buttons = changeTag ? [{ label: "Change answer", style: STYLE.secondary, custom_id: `ab:desk:${id}:change:${changeTag}` }] : [];
  return { id, type: "question", edit: true, text: resolved(firstLine, shape.RULES.icons.done, tail), buttons };
}

// The spec resumed on the answer, or ended without it (`how`): every question card of the wait loses its buttons (a press would change nothing).
function closed(id, firstLine, answer, how) {
  const icon = how === "resumed" ? shape.RULES.icons.done : shape.RULES.icons.info;
  return { id, type: "question", edit: true, text: resolved(firstLine, icon, `answered ${answer}; ${how}`), buttons: [] };
}

// A tapped card (`row`: its desk_cards row): its first line and `line`, no buttons. done: the tap did what the card asked.
function shut(row, line, done = true) {
  const { icons } = shape.RULES;
  return { id: row.id, type: row.type, edit: true, text: resolved(String(row.text).split("\n")[0], done ? icons.done : icons.info, line), buttons: [] };
}

// phase: started | queued | waiting | done | failed
function lead(id, phase, ask, more) {
  const r = shape.fit(`on-demand lead ${phase}: ${ask}${more ? ` (${more})` : ""}`, phase === "failed" ? "failed" : phase === "done" ? "done" : "info");
  return { id, type: "lead", ...shaped(r), buttons: [] };
}

module.exports = { reply, confirm, slot, question, edited, closed, shut, optionLabel, lead, STYLE };
