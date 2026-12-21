"use strict";
// Warnings `registry validate` prints about a plan's patch blocks and review flags (S2 C3, D1, D2).
const pp = require("../plan_patch.js");

const META = /```json:metadata[ \t]*\r?\n([\s\S]*?)```/g;

function metadata(description) {
  let last = null; // the LAST json:metadata fence wins
  for (const m of String(description || "").matchAll(META)) last = m[1];
  if (last === null) return {};
  try {
    const o = JSON.parse(last);
    return o && typeof o === "object" && !Array.isArray(o) ? o : {};
  } catch { return {}; }
}

// planWarnings(planText, tasksJsonText) -> `warn:` lines in task order; [] for text it cannot parse.
function planWarnings(planText, tasksJsonText) {
  let doc;
  try { doc = JSON.parse(tasksJsonText); } catch { return []; }
  const list = Array.isArray(doc) ? doc : doc && doc.tasks;
  if (!Array.isArray(list)) return [];
  const out = [];
  list.forEach((t, i) => {
    const n = i + 1;
    const meta = metadata((t || {}).description);
    const files = Array.isArray(meta.files) ? meta.files : [];
    const bad = (why) => out.push(`warn: Task ${n}: Patch block does not parse as a diff: ${why}`);
    const patch = pp.patchOf(planText, n);
    if (patch !== null) {
      const r = pp.patchPaths(patch);
      if (r.error) bad(r.error);
      else for (const p of r.paths) {
        if (!files.includes(p)) out.push(`warn: Task ${n}: Patch names a file outside the task's files: ${p}`);
      }
    } else if (pp.section(planText, n).some((l) => l.trim() === "**Patch:**")) {
      bad("no closed diff fence after **Patch:**");
    }
    if (meta.review === "skip") {
      const bads = pp.unskippable(files);
      if (bads.length) out.push(`warn: Task ${n}: review: skip on a task with non-test, non-doc files: ${bads.join(", ")}`);
    }
  });
  return out;
}

module.exports = { planWarnings };
