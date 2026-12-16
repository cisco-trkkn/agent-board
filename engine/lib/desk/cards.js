"use strict";
// Desk cards (desk spec §2 Path out): the objects the engine appends to the feed file as `card` lines and the bridge posts.
// Types: reply (text), confirm (action summary, Confirm and Cancel), question (a parked wait, one button per option, the
// recommendation and its confidence), lead (on-demand lead started, waiting, done). Pure.
const TEXT_MAX = 1900; // one Discord message (2000) with room for the bridge's own cut marker
const STYLE = { primary: 1, secondary: 2, success: 3, danger: 4 };
const cut = (s) => { const t = String(s === undefined || s === null ? "" : s); return t.length > TEXT_MAX ? `${t.slice(0, TEXT_MAX - 1)}…` : t; };
const parse = (s) => { if (s && typeof s === "object") return s; try { return JSON.parse(s); } catch (_) { return null; } };

// extra: {react: "💡", react_to: "<message id>"} turns the reply into a reaction on that message.
function reply(id, text, extra = {}) {
  return { id, type: "reply", text: cut(text), buttons: [], ...extra };
}

function confirm(id, summary, hashTag) {
  return { id, type: "confirm", text: cut(`Confirm: ${summary}`), buttons: [
    { label: "Confirm", style: STYLE.success, custom_id: `ab:desk:${id}:confirm:${hashTag}` },
    { label: "Cancel", style: STYLE.secondary, custom_id: `ab:desk:${id}:cancel:${hashTag}` },
  ] };
}

// wait: a waits row. An approval hold (step core:hold:…) gets Approve and Deny, bound to the wait and the call by holdTag
// (actions.holdTag); typed text and option buttons never answer it. Without a tag it has no buttons. `grace` is the line
// of a spec that holds the queue for this wait (engine-hold-grace-wait), or nothing.
function question(id, wait, holdTag, grace) {
  const rec = parse(wait.recommendation) || {};
  const options = String(wait.options || "approve|deny|fail").split("|").filter(Boolean);
  const hold = String(wait.step || "").startsWith("core:hold:");
  const who = String(wait.spec).startsWith("lead:") ? "on-demand lead" : wait.spec;
  const lines = [`${who}: ${wait.question}`];
  // a question that carries its evidence (queue-fixes D13) already ends with the recommendation: it is shown as it is
  if (rec.option && !String(wait.question).includes(`I recommend ${rec.option} (${rec.confidence}): `)) lines.push(`I recommend: ${rec.option} (${rec.confidence}): ${rec.why}`);
  if (grace) lines.push(grace);
  const buttons = hold ? (holdTag ? [
    { label: "Approve", style: STYLE.success, custom_id: `ab:desk:${id}:hold:approve:${holdTag}` },
    { label: "Deny", style: STYLE.secondary, custom_id: `ab:desk:${id}:hold:deny:${holdTag}` },
  ] : []) : options.slice(0, 25).map((o, i) => ({ label: o.slice(0, 80), style: o === rec.option ? STYLE.success : STYLE.secondary,
    custom_id: `ab:desk:${id}:opt:${i}` }));
  return { id, type: "question", text: cut(lines.join("\n")), buttons };
}

// An answer stored for its turn (engine-keeps-going): the question card's new text, in place (`edit`), with no buttons.
// A first line too long for one message is cut, never the answered line. `when` replaces `resumes when <holder> is
// done` for an answer that waits for no spec (`resumes next`, `resumes after the pause`).
function edited(id, firstLine, answer, answeredAt, holder, changeTag, when) {
  const at = new Date(answeredAt * 1000).toISOString().slice(11, 16); // UTC HH:MM
  const tail = `answered ${answer} at ${at}Z; ${when || `resumes when ${holder} is done`}`;
  const room = TEXT_MAX - tail.length - 1;
  const head = firstLine.length > room ? `${firstLine.slice(0, room - 1)}…` : firstLine;
  const buttons = changeTag ? [{ label: "Change answer", style: STYLE.secondary, custom_id: `ab:desk:${id}:change:${changeTag}` }] : [];
  return { id, type: "question", edit: true, text: `${head}\n${tail}`, buttons };
}

// The spec resumed on the answer, or ended without it (`how`): every question card of the wait loses its buttons (a press would change nothing).
function closed(id, firstLine, answer, how) {
  const tail = `answered ${answer}; ${how}`;
  const room = TEXT_MAX - tail.length - 1;
  const head = firstLine.length > room ? `${firstLine.slice(0, room - 1)}…` : firstLine;
  return { id, type: "question", edit: true, text: `${head}\n${tail}`, buttons: [] };
}

// phase: started | queued | waiting | done | failed
function lead(id, phase, ask, more) {
  return { id, type: "lead", text: cut(`on-demand lead ${phase}: ${ask}${more ? ` (${more})` : ""}`), buttons: [] };
}

module.exports = { reply, confirm, question, edited, closed, lead, TEXT_MAX, STYLE };
