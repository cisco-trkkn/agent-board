"use strict";
// `engine question` (S4 b spec): the writers' door to the one question table. open, withdraw, answered, applied and list
// are here; tick (the question loop when no engine runs) is tick.js, passed in as h.tick. The board (board/questions.py)
// is the main caller; `engine ask` (cli.js) writes the resident lead's rows.
const fs = require("node:fs");
const dbm = require("../engine/db");
const paths = require("../engine/paths");
const store = require("./store");
const { KEY_RE } = require("../threads/store");

const USAGE = 'usage: engine question open "<question>" --source permission|merge|scout|prompt|memory --subject <s> --key <k> --option <a> --option <b> '
  + "[--spec <s>] [--evidence <t>] [--ref <json>] [--thread idea:<slug>] | withdraw <qN>|--key <k> --reason <r> | answered | applied <qN> --result <r> | list | tick [--project P]";
const VALUE = ["--source", "--subject", "--key", "--option", "--spec", "--evidence", "--ref", "--thread", "--reason", "--result", "--project"];

// -> {verb, pos, flags: {option: [..], <flag>: <value>}} or {error}
function parse(args) {
  const [verb, ...rest] = args;
  const pos = []; const flags = { option: [] };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (VALUE.includes(a)) {
      const v = rest[++i];
      if (v === undefined || v.startsWith("--")) return { error: `${a} needs a value` };
      if (a === "--option") flags.option.push(v); else flags[a.slice(2)] = v;
    } else if (a.startsWith("--")) return { error: `unknown option ${a}` };
    else pos.push(a);
  }
  return { verb, pos, flags };
}

const line = (r) => JSON.stringify({ id: store.qid(r), source: r.source, subject: r.subject, spec: r.spec, wait: r.wait, key: r.key,
  question: r.question, options: String(r.options || "").split("|"), answer: r.answer, answered_by: r.answered_by,
  ref: r.ref ? JSON.parse(r.ref) : null, asked_at: r.asked_at });

function open(p, project, io, usage, now) {
  const f = p.flags;
  if (p.pos.length !== 1 || !p.pos[0].trim()) return usage("give the question once");
  if (!store.BOARD.includes(f.source)) return usage("--source must be permission, merge, scout, prompt or memory (hold, park and lead rows are the engine's own)");
  if (!f.subject || !f.key) return usage("--subject and --key are required");
  if (f.option.length < 2 || f.option.length > 10) return usage("give 2 to 10 options");
  if (f.option.some((o) => !store.OPTION_RE.test(o))) return usage("options are 1-40 characters of A-Za-z0-9._-");
  if (new Set(f.option).size !== f.option.length) return usage("options must differ");
  let ref = null;
  if (f.ref !== undefined) {
    try { ref = JSON.parse(f.ref); } catch (_) { ref = undefined; }
    if (!ref || typeof ref !== "object" || Array.isArray(ref)) return usage("--ref must be a JSON object");
  }
  if (f.thread !== undefined && !KEY_RE.test(f.thread)) return usage("--thread is idea:<slug>");
  const d = dbm.open(project);
  try {
    const r = store.create(d, { source: f.source, subject: f.subject, key: f.key, question: p.pos[0], options: f.option, spec: f.spec,
      evidence: f.evidence, ref, thread: f.thread }, now);
    io.out(r.existing ? `${store.qid(r.row)} existing` : store.qid(r.row));
    return 0;
  } finally { d.close(); }
}

function withdraw(p, project, io, usage, now) {
  const f = p.flags;
  if (!f.reason || !f.reason.trim()) return usage("--reason is required");
  const id = p.pos.length === 1 ? store.parseQid(p.pos[0]) : null;
  if (p.pos.length > 1 || (p.pos.length === 1) === !!f.key || (p.pos.length === 1 && id === null)) return usage("name one question: <qN> or --key <k>");
  if (!fs.existsSync(paths.dbPath(project))) { io.out("nothing to withdraw"); return 0; }
  const d = dbm.open(project);
  try {
    // read, check and write under one write lock: a card, pinged_at or answer written by another connection is not lost
    const res = dbm.tx(d, () => {
      const r = id !== null ? store.get(d, id) : store.live(d, f.key);
      if (!r || r.withdrawn_at !== null || r.applied_at !== null) return { rc: 0, out: "nothing to withdraw" };
      if (r.source === "hold" || r.source === "park") return { rc: 1, err: `engine: question: ${store.qid(r)} is the engine's own (${r.source})\n` };
      store.saveIn(d, "withdrawn", store.withdrawn(r, f.reason, now), now);
      return { rc: 0, out: `withdrawn ${store.qid(r)}` };
    });
    if (res.err) io.err(res.err);
    if (res.out) io.out(res.out);
    return res.rc;
  } finally { d.close(); }
}

function applied(p, project, io, usage, now) {
  const id = p.pos.length === 1 ? store.parseQid(p.pos[0]) : null;
  if (id === null || !p.flags.result) return usage("applied <qN> --result <text>");
  if (!fs.existsSync(paths.dbPath(project))) { io.err(`engine: question: no question ${p.pos[0]}\n`); return 1; }
  const d = dbm.open(project);
  try {
    // read, check and write under one write lock (see withdraw)
    const res = dbm.tx(d, () => {
      const r = store.get(d, id);
      if (!r) return { rc: 1, err: `engine: question: no question ${p.pos[0]}\n` };
      if (r.applied_at !== null) return { rc: 0, out: `already applied ${store.qid(r)}` };
      if (r.answered_at === null || r.withdrawn_at !== null) return { rc: 1, err: `engine: question: ${store.qid(r)} is not answered\n` };
      store.saveIn(d, "applied", store.applied(r, p.flags.result, now), now);
      return { rc: 0, out: `applied ${store.qid(r)}` };
    });
    if (res.err) io.err(res.err);
    if (res.out) io.out(res.out);
    return res.rc;
  } finally { d.close(); }
}

function read(project, io, rowsOf) {
  if (!fs.existsSync(paths.dbPath(project))) return 0;
  const d = dbm.open(project);
  try { for (const r of rowsOf(d)) io.out(line(r)); return 0; } finally { d.close(); }
}

// h: {resolveProject(flags, io), now(), tick?(project, io)}
async function main(args, io, h) {
  const p = parse(args);
  const usage = (why) => { io.err(`engine: question: ${why ? `${why}; ` : ""}${USAGE}\n`); return 2; };
  if (p.error) return usage(p.error);
  if (!["open", "withdraw", "answered", "applied", "list", "tick"].includes(p.verb)) return usage();
  const project = h.resolveProject(p.flags, io);
  if (!project) return 2;
  const now = h.now();
  if (p.verb === "open") return open(p, project, io, usage, now);
  if (p.verb === "withdraw") return withdraw(p, project, io, usage, now);
  if (p.verb === "applied") return applied(p, project, io, usage, now);
  if (p.pos.length) return usage();
  if (p.verb === "answered") return read(project, io, store.forBoard);
  if (p.verb === "list") return read(project, io, store.openRows);
  return h.tick ? h.tick(project, io) : usage("tick is not wired");
}

module.exports = { main, USAGE };
