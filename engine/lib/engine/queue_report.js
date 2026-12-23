"use strict";
// The queue's morning report (spec sections 7 and 11): `render` is the text, a pure function of the database and the
// outputs of the outside reads; `write` is the engine's report hook (core.start({report})). Every outside
// call is a `steps.run` row of a never-park kind, so a failing read or notice leaves a note, never a parked queue. The
// run watch's kills.jsonl (<state dir>/watch/kills.jsonl, board/tc_env.state_dir()'s rule) is one more output: a missing
// or unreadable file is "none". The hook is idempotent: run twice it gives one file and one commit.
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const steps = require("./steps");
const db_ = require("./db");
const integrate = require("./integrate");
const inbox = require("./inbox");
const improve = require("../improve");
const threads = require("../threads/store");
const { redact } = require("./redact");

const REPORT_DIR = "docs/superpowers/reports";
const METRICS_FILES = ["docs/superpowers/metrics/runs.jsonl", "docs/superpowers/metrics/tasks.jsonl"];
const parse = (s) => { try { return JSON.parse(s) || {}; } catch (_) { return {}; } };
const isoOf = (ts) => new Date(ts * 1000).toISOString();
const firstLine = (s) => String(s || "").split("\n").map((l) => l.trim()).find(Boolean) || "";

// The queue being reported: the specs added since the last queue_finished, with the seq and time of the first.
function queueOf(db) {
  const fin = db.prepare("SELECT MAX(seq) AS s FROM events WHERE kind='queue_finished'").get().s || 0;
  // only the queue's specs (`engine enqueue` writes spec_added with queued: true); a spec `engine run` added is not in the report
  const adds = db.prepare("SELECT seq, ts, spec FROM events WHERE kind='spec_added' AND json_extract(detail, '$.queued')=1 AND seq>? ORDER BY seq").all(fin);
  const ids = adds.map((a) => a.spec);
  const specs = ids.length
    ? db.prepare(`SELECT * FROM specs WHERE id IN (${ids.map(() => "?").join(",")}) ORDER BY position, created_at`).all(...ids) : [];
  return { fin, first: adds[0] || null, specs };
}
const dateOf = (q, now) => isoOf(q.first ? q.first.ts : (typeof now === "function" ? now() : Date.now() / 1000)).slice(0, 10);
const marker = (project, q) => `<!-- engine-queue: ${project} ${q.first ? q.first.seq : 0} -->`;
const textOf = (file) => { try { return fs.readFileSync(file, "utf8"); } catch (_) { return null; } };

// <date>-queue.md, then -queue-2, -queue-3, ...: the first name that is free, or holds THIS queue's marker line (anywhere:
// the lead appends its rulings below it).
// Shared by reportPath and write, so both pick the same file.
function reportName(ctx, q) {
  const date = dateOf(q, ctx.now);
  const want = marker(ctx.project, q);
  for (let n = 1; ; n++) {
    const rel = path.join(REPORT_DIR, n === 1 ? `${date}-queue.md` : `${date}-queue-${n}.md`);
    const text = textOf(path.resolve(ctx.repo, rel));
    if (text === null || text.split("\n").includes(want)) return rel;
  }
}
const reportPath = (ctx) => reportName(ctx, queueOf(ctx.db));

// The improvement loop as of its last tick (improve plan Task 11): the tick's `improve_step` counts in one line, then one
// line per proposal in `trial` with the specs that ran its variant so far (their `improve_variants` events) of its length.
// The tick this report starts runs after it, so its verdicts are in the next report.
function improveLines(db) {
  const out = [];
  const start = db.prepare("SELECT seq, ts FROM events WHERE kind='improve_step' AND json_extract(detail, '$.step')='start' ORDER BY seq DESC LIMIT 1").get();
  if (start) {
    const parts = db.prepare("SELECT detail FROM events WHERE kind='improve_step' AND json_extract(detail, '$.tick')=? ORDER BY seq").all(start.seq)
      .map((e) => parse(e.detail)).map((d) => [d.step, Object.entries(d.counts && typeof d.counts === "object" ? d.counts : {})])
      .filter(([, counts]) => counts.length)
      .map(([step, counts]) => `${step} ${counts.map(([k, v]) => `${k} ${typeof v === "object" ? JSON.stringify(v) : v}`).join(", ")}`);
    out.push(`Last tick ${isoOf(start.ts)}: ${parts.join("; ") || "nothing counted"}`, "");
  }
  const trials = db.prepare("SELECT id, trial_len FROM proposals WHERE state='trial' ORDER BY created_at, id").all();
  if (!trials.length) { out.push("no trials"); return out; }
  const ran = db.prepare("SELECT spec, detail FROM events WHERE kind='improve_variants' AND spec IS NOT NULL ORDER BY seq").all()
    .map((e) => ({ spec: e.spec, ids: (parse(e.detail).variants || []).map((v) => v && v.id) }));
  for (const p of trials) {
    const n = new Set(ran.filter((r) => r.ids.includes(p.id)).map((r) => r.spec)).size;
    out.push(`- ${p.id} trial: ${n}/${p.trial_len == null ? 5 : p.trial_len} specs`);
  }
  return out;
}

// The run watch's kill log: $TC_STATE, else ${TMPDIR:-/tmp}/tmux-ctl-<uid> (board/tc_env.state_dir()), then watch/kills.jsonl.
function killsPath(env) {
  const base = env.TC_STATE || `${String(env.TMPDIR || "/tmp").replace(/\/+$/, "")}/tmux-ctl-${process.getuid()}`;
  return path.join(base, "watch", "kills.jsonl");
}

// The Seen section: this project's kills from the queue's first spec_added on, one line each; `raw` is the file's lines
// (null: no file). A line that is not a kill record is skipped and counted. A kill's command is redacted (redact.js), as
// is every command this report prints (S1 goal 4): a question can quote the held command.
function seenLines(raw, project, since) {
  if (!Array.isArray(raw)) return ["none"];
  const out = [];
  let bad = 0;
  for (const l of raw) {
    if (!String(l).trim()) continue;
    let k;
    try { k = JSON.parse(l); } catch (_) { bad++; continue; }
    if (!k || typeof k !== "object" || typeof k.at !== "string" || Number.isNaN(Date.parse(k.at))) { bad++; continue; }
    if (k.project !== project || since === null || Date.parse(k.at) / 1000 < Math.floor(since)) continue;
    out.push(`${k.at} ${k.project} ${k.window}: killed ${redact(k.cmd)} after ${Math.floor(Number(k.elapsed_s) / 60)} min (cap ${Math.floor(Number(k.cap_s) / 60)} min)`);
  }
  if (!out.length) out.push("none");
  if (bad) out.push(`(${bad} unreadable lines)`);
  return out;
}

// ---- render ----------------------------------------------------------------------------------------------------

function render({ db, project, outputs = {}, now }) {
  const q = queueOf(db);
  const o = { batches: {}, ...outputs };
  const out = [`# Queue report ${dateOf(q, now)}`, "", `Written by the engine (${project}).`, "", "## Specs", ""];
  const evs = (spec, kind) => db.prepare("SELECT * FROM events WHERE spec=? AND kind=? ORDER BY seq").all(spec, kind).map((e) => ({ ...e, d: parse(e.detail) }));
  for (const s of q.specs) {
    out.push(`### ${s.id}`, "", `- Outcome: ${redact(s.outcome || s.state)}`, `- Runner: ${s.runner}`, `- Branch: ${s.branch || "-"}`);
    const merged = evs(s.id, "integrated").filter((e) => e.d.merge).pop();
    if (merged) out.push(`- Merge commit: ${merged.d.merge}`);
    for (const f of evs(s.id, "flake")) out.push(`- flaky: ${(f.d.jobs || []).join(", ")}`);
    const mr = /^mr (\S+)/.exec(String(s.outcome || ""));
    if (mr) out.push(`- MR: ${mr[1]}`);
    if (s.runner !== "lead") {
      const lower = db.prepare("SELECT 1 FROM jobs WHERE spec=? AND ended_at IS NOT NULL AND started_at IS NOT NULL AND tokens IS NULL LIMIT 1").get(s.id);
      out.push(`- Spend: attempts ${s.spent_attempts || 0}/${s.budget_attempts == null ? "-" : s.budget_attempts} · tokens ${s.spent_tokens || 0}/${s.budget_tokens == null ? "-" : s.budget_tokens}${lower ? " (lower bound)" : ""}`);
    }
    if (s.runner === "lead") out.push("- Rulings:", "  - (lead-run: the lead appends its rulings)");
    else {
      const r = evs(s.id, "ruling");
      if (!r.length) out.push("- Rulings: none");
      else { out.push("- Rulings:"); for (const e of r) out.push(`  - ${redact(e.d.text)} — cost if wrong: ${redact(e.d.cost_if_wrong)}`); }
    }
    const win = [...new Set(evs(s.id, "needs_you").map((e) => (/permission prompt in (.+)$/.exec(e.d.text || "") || [])[1] || e.job).filter(Boolean))];
    out.push(win.length ? `- Permission prompts seen: ${win.join(", ")}` : "- Permission prompts seen: none");
    out.push(`- Agent calls denied: ${evs(s.id, "agent_denied").length}`);
    const gates = db.prepare("SELECT question FROM waits WHERE spec=? AND kind='user_gate' AND answered_at IS NULL ORDER BY asked_at").all(s.id);
    if (!gates.length) out.push("- User gates waiting: none");
    else { out.push("- User gates waiting:"); for (const g of gates) out.push(`  - ${redact(g.question)}`); }
    const lead = evs(s.id, "lead_tasks").pop();
    if (lead) {
      out.push("- Lead tasks to run:");
      for (const t of lead.d.tasks || []) out.push(`  - Task ${t.n}: ${redact(String(t.subject).replace(/^Task \d+:\s*/, ""))}`);
    }
    out.push("");
  }
  out.push("## Awaiting you", "");
  const waits = q.specs.map((s) => db.prepare("SELECT * FROM waits WHERE spec=? AND answered_at IS NULL ORDER BY asked_at DESC LIMIT 1").get(s.id)).filter(Boolean);
  if (!waits.length) out.push("none", "");
  for (const w of waits) {
    const rec = parse(w.recommendation);
    out.push(`### ${w.spec}`, "");
    if (rec.option) out.push(`- I recommend: ${rec.option} (${rec.confidence}): ${redact(rec.why)}`);
    out.push(`- Question: ${redact(w.question)}`, `- Answer with: tmux-ctl engine signal ${w.spec} ${w.options}`, "");
  }
  out.push("## Metrics", "");
  const batches = Object.keys(o.batches);
  if (!batches.length) out.push("(no batch)");
  for (const b of batches) {
    const x = o.batches[b];
    out.push(`### Batch ${b}`, "", x.reportErr ? `(not available: ${x.reportErr})` : String(x.report || "").trimEnd() || "(empty)", "");
    if (x.analysisErr) out.push(`Analysis: (not available: ${x.analysisErr})`);
    else for (const p of x.analysis || []) out.push(`Analysis: ${p}`);
    out.push("");
  }
  out.push(o.statusErr ? `(not available: ${o.statusErr})` : (String(o.status || "").split("\n").find((l) => l.startsWith("PCEE:")) || firstLine(o.status) || "(no status)"), "");
  out.push("## Seen", "", ...seenLines(o.kills, project, q.first ? q.first.ts : null), "");
  out.push("## Sleep", "");
  if (o.sleepsErr) out.push(`(not available: ${o.sleepsErr})`);
  else if (!(o.sleeps || []).length) out.push("none");
  else for (const l of o.sleeps) out.push(l);
  out.push("", "## Improve", "");
  try { out.push(...improveLines(db)); } catch (e) { out.push(`(not available: ${firstLine(e && e.message)})`); }
  out.push("", marker(project, q), "");
  return out.join("\n");
}

// ---- write -----------------------------------------------------------------------------------------------------

const envOf = (ctx) => ({ ...process.env, ...(ctx.env || {}) });
const spawn = (ctx, cmd, args, opts = {}) => cp.spawnSync(cmd, args, { encoding: "utf8", timeout: 120000, cwd: ctx.repo, env: envOf(ctx), ...opts });
const git = (ctx, args) => spawn(ctx, "git", ["-C", ctx.repo, ...args]);
const ctlOf = (ctx) => ctx.tmuxCtl || process.env.TC_TMUX_CTL || path.join(ctx.repo, "bin/tmux-ctl");

// One outside call as a step of a never-park kind. Returns {out} or {err} (the first error line); never throws.
function call(ctx, q, kind, key, argv) {
  try {
    const r = steps.run(ctx.db, { key, spec: null, kind, facts: { argv } }, () => {
      const p = spawn(ctx, ctlOf(ctx), argv);
      if (p.error || p.status !== 0) throw new Error(firstLine(p.stderr) || firstLine(p.stdout) || (p.error && p.error.message) || `exit ${p.status}`);
      return { out: p.stdout || "" };
    }, { now: ctx.now });
    return { out: r.result.out };
  } catch (e) { return { err: firstLine(e && e.message) || "failed" }; }
}

// A report file this queue wrote and a kill left uncommitted is not "someone's work": it is made again below, so it
// goes before the live-checkout check (which then still runs in full, git processes included).
function dropUncommitted(ctx, rel) {
  const abs = path.resolve(ctx.repo, rel);
  if (fs.existsSync(abs) && git(ctx, ["ls-files", "--error-unmatch", "--", rel]).status !== 0) fs.rmSync(abs);
}

// One report_uncommitted event per report file: a rerun of the hook does not write it again.
function uncommitted(ctx, reason, rel) {
  if (ctx.db.prepare("SELECT 1 FROM events WHERE kind='report_uncommitted' AND json_extract(detail, '$.path')=? LIMIT 1").get(rel)) return;
  db_.event(ctx.db, { kind: "report_uncommitted", ts: typeof ctx.now === "function" ? ctx.now() : Date.now() / 1000, reason, path: rel });
}

function write(ctx) {
  const q = queueOf(ctx.db);
  const seq = q.first ? q.first.seq : 0;
  const o = { batches: {} };
  const batches = [...new Set(q.specs.map((s) => s.batch).filter((b) => b !== null && b !== undefined && b !== ""))];
  const analysis = [];
  for (const b of batches) {
    const rep = call(ctx, q, "registry_report", `metrics_report:${seq}:${b}`, ["metrics", "report", String(b)]);
    const reg = call(ctx, q, "registry_report", `registry_report:${seq}:${b}`, ["registry", "report", String(b)]);
    const paths = (reg.out || "").split("\n").map((l) => l.trim()).filter(Boolean);
    analysis.push(...paths);
    o.batches[b] = { report: rep.out, reportErr: rep.err, analysis: paths, analysisErr: reg.err };
  }
  const st = call(ctx, q, "registry_report", `metrics_status:${seq}`, ["metrics", "status"]);
  o.status = st.out; o.statusErr = st.err;
  const sl = call(ctx, q, "registry_report", `awake_sleeps:${seq}`, ["awake", "sleeps", q.first ? isoOf(q.first.ts) : isoOf(typeof ctx.now === "function" ? ctx.now() : Date.now() / 1000)]);
  o.sleeps = (sl.out || "").split("\n").map((l) => l.trimEnd()).filter(Boolean); o.sleepsErr = sl.err;
  try { o.kills = fs.readFileSync(killsPath(envOf(ctx)), "utf8").split("\n"); } catch (_) { o.kills = null; }

  const rel = reportName(ctx, q);
  const abs = path.resolve(ctx.repo, rel);
  dropUncommitted(ctx, rel);
  const why = integrate.liveCheckoutBusy({ db: ctx.db, repo: ctx.repo, env: ctx.env }) || (git(ctx, ["rev-parse", "--abbrev-ref", "HEAD"]).stdout || "").trim() !== "main" && "main is not checked out";
  // After a kill past the commit the tracked file is final: writing it again could leave it modified (a read that failed the first time works now)
  const committed = ctx.db.prepare("SELECT 1 FROM steps WHERE key=? AND state='done'").get(`commit_report:${rel}`);
  if (!committed) {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, render({ db: ctx.db, project: ctx.project, outputs: o, now: ctx.now }));
  }

  if (why) {
    const reason = why === true || typeof why !== "string" ? "cannot commit" : (why === "dirty" || why === "busy" ? `the live checkout is ${why}` : why);
    uncommitted(ctx, reason, rel);
  } else {
    const key = `commit_report:${rel}`;
    try {
      steps.run(ctx.db, { key, spec: null, kind: "commit_report", facts: { path: rel } }, () => {
        if (steps.CHECKS.commit_report({ ...ctx, mainRepo: ctx.repo }, { key }) === "done") return { path: rel, reused: true }; // killed after the commit, before its done
        const files = [rel, ...METRICS_FILES, ...analysis].filter((p, i, a) => a.indexOf(p) === i)
          .map((p) => path.relative(ctx.repo, path.resolve(ctx.repo, p))).filter((p) => !p.startsWith("..") && fs.existsSync(path.resolve(ctx.repo, p)));
        const add = git(ctx, ["add", "--", ...files]);
        if (add.status !== 0) throw new Error(`git add: ${firstLine(add.stderr)}`);
        const c = git(ctx, ["commit", "-q", "-m", `docs(report): queue ${dateOf(q, ctx.now)}\n\nEngine-Step: ${key}`, "--", ...files]);
        if (c.status !== 0) throw new Error(`git commit: ${firstLine(c.stderr) || firstLine(c.stdout)}`);
        return { path: rel };
      }, { now: ctx.now });
    } catch (e) {
      uncommitted(ctx, `commit failed: ${firstLine(e && e.message)}`, rel);
    }
  }
  call(ctx, q, "artifact", `artifact:${seq}:${rel}`, ["artifact", abs]);
  // The improvement loop's tick after a committed report (improve plan Task 11): one `schedule` row per report date, drained
  // like any schedule row (schedule.handleRow; its name is `improve`). An uncommitted report writes none, and
  // TC_IMPROVE_TICK=0 turns the row off (the engine tests' seam, engine/test/engine_helpers.js tmpEnv). Only the loop's own
  // repo gets the row (improve.isLoopRepo): another project's queue never schedules a tick.
  if (envOf(ctx).TC_IMPROVE_TICK !== "0" && improve.isLoopRepo(ctx.repo, envOf(ctx)) && ctx.db.prepare("SELECT 1 FROM steps WHERE key=? AND state='done'").get(`commit_report:${rel}`)) {
    inbox.insert(ctx.db, { source: "schedule", source_id: `improve@${dateOf(q, ctx.now)}`, kind: "run",
      payload: { command: "tmux-ctl improve tick", skip_if_weekly_usage: 85, cwd: ctx.repo } }, typeof ctx.now === "function" ? ctx.now() : undefined);
  }
  // A queue with a lead-run spec or a `keep` spec (what an `ask` answer enqueues with) has merge requests or rulings still to
  // post: the Mac must stay awake until the lead hears `queue finished`, and the lead's rule ends with `tmux-ctl awake off`.
  // An active idea thread keeps it awake too: watchdog rule 10 releases the hold when the last one parks.
  if (!q.specs.some((s) => s.runner === "lead" || s.integration === "keep") && !threads.active(ctx.db).length) call(ctx, q, "awake_off", `awake_off:${seq}`, ["awake", "off"]);
  return rel;
}

module.exports = { render, write, reportPath, reportName, queueOf, killsPath, seenLines };
