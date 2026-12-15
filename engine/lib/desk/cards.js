"use strict";
// Desk cards (desk spec §2 Path out): the objects the engine appends to the feed file as `card` lines and the bridge posts.
// Types: reply (text), confirm (action summary, Confirm and Cancel), question (a parked wait, one button per option, the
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

// wait: a waits row. An approval hold (step core:hold:…) gets Approve and Deny, bound to the wait and the call by holdTag
// (actions.holdTag); typed text and option buttons never answer it. Without a tag it has no buttons.
function question(id, wait, holdTag) {
  const rec = parse(wait.recommendation) || {};
  const options = String(wait.options || "approve|deny|fail").split("|").filter(Boolean);
  const hold = String(wait.step || "").startsWith("core:hold:");
  const who = String(wait.spec).startsWith("lead:") ? "on-demand lead" : wait.spec;
  const q = String(wait.question === undefined || wait.question === null ? "" : wait.question);
  const nl = q.indexOf("\n");
  // a question that carries its evidence (queue-fixes D13) already ends with the recommendation: that text stays in the detail
  const carried = !!rec.option && q.includes(`I recommend ${rec.option} (${rec.confidence}): `);
  const r = shape.format({ kind: "needs_you", subject: who, outcome: nl < 0 ? q : q.slice(0, nl),
    ask: rec.option ? `I recommend ${rec.option} (${rec.confidence})` : "Pick an option below",
    bullets: rec.why && !carried ? [rec.why] : [], detail: nl < 0 ? "" : q.slice(nl + 1) });
  const buttons = hold ? (holdTag ? [
    { label: "Approve", style: STYLE.success, custom_id: `ab:desk:${id}:hold:approve:${holdTag}` },
    { label: "Deny", style: STYLE.secondary, custom_id: `ab:desk:${id}:hold:deny:${holdTag}` },
  ] : []) : options.slice(0, 25).map((o, i) => ({ label: o.slice(0, 80), style: o === rec.option ? STYLE.success : STYLE.secondary,
    custom_id: `ab:desk:${id}:opt:${i}` }));
  return { id, type: "question", ...shaped(r), buttons };
}

// An answer stored for its turn (engine-keeps-going): the question card's new text, in place (`edit`), with no buttons.
// The answered line is never clipped; the first line is, to the shape's head length.
function edited(id, firstLine, answer, answeredAt, holder) {
  const at = new Date(answeredAt * 1000).toISOString().slice(11, 16); // UTC HH:MM
  const tail = `${shape.RULES.bullet}answered ${answer} at ${at}Z; resumes when ${holder} is done`;
  const [head] = shape.clip(String(firstLine).replace(/^⏸/, shape.RULES.icons.done), shape.RULES.post.max_head_chars);
  return { id, type: "question", edit: true, text: `${head}\n${tail}`, buttons: [] };
}

// phase: started | queued | waiting | done | failed
function lead(id, phase, ask, more) {
  const r = shape.fit(`on-demand lead ${phase}: ${ask}${more ? ` (${more})` : ""}`, phase === "failed" ? "failed" : phase === "done" ? "done" : "info");
  return { id, type: "lead", ...shaped(r), buttons: [] };
}

module.exports = { reply, confirm, question, edited, lead, STYLE };
