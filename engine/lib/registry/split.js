"use strict";

const META_RE = /```json:metadata[ \t]*\n(.*?)\n```/s;
// A clause that only names a task's own support work: never a deliverable of its own.
const SUPPORT = /\b(tests?|fixtures?|docs?|wiring|real[- ]state|real run|live check|e2e|checks?|suite)\b/i;

// clauses(subject) -> the subject's top-level clauses: split on `;` and ` + `, never inside backticks or parentheses.
function clauses(subject) {
  const out = [];
  let cur = "", tick = false, depth = 0;
  for (let i = 0; i < subject.length; i++) {
    const c = subject[i];
    if (c === "`") tick = !tick;
    else if (!tick && c === "(") depth++;
    else if (!tick && c === ")" && depth > 0) depth--;
    const top = !tick && depth === 0;
    if (top && c === ";") { out.push(cur); cur = ""; continue; }
    if (top && c === "+" && subject[i - 1] === " " && subject[i + 1] === " ") { out.push(cur); cur = ""; continue; }
    cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

// splitLines(tasksJsonText) -> `warn:` and `note:` lines for standard tasks whose subject joins deliverables.
function splitLines(tasksJsonText) {
  let tasks;
  try { tasks = JSON.parse(tasksJsonText).tasks || []; } catch (_) { return []; }
  const out = [];
  tasks.forEach((t, i) => {
    const m = META_RE.exec(t.description || "");
    let meta = {};
    try { meta = m ? JSON.parse(m[1]) : {}; } catch (_) { meta = {}; }
    if (meta.modelTier !== "standard") return;
    const subject = t.subject || "";
    const num = /Task (\d+)/.exec(subject);
    const n = num ? num[1] : String(i + 1);
    const body = subject.replace(/^.*?Task \d+[a-z]?:\s*/, "");
    const parts = clauses(body).filter((p) => !SUPPORT.test(p));
    if (parts.length < 2) return;
    if (typeof meta.oneDeliverable === "string" && meta.oneDeliverable.trim()) {
      out.push(`note: Task ${n} one deliverable: ${meta.oneDeliverable.trim()}`);
    } else {
      out.push(`warn: standard task joins deliverables: Task ${n} (${parts.join(" | ")})`);
    }
  });
  return out;
}

module.exports = { clauses, splitLines };
