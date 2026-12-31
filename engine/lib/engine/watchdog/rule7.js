"use strict";
// Watchdog rule 7: red CI on an engine PR is posted once per (url, round), beside the ci_fix job the strategy starts.
// It reads the `integrated` events whose outcome is `ci_red`, in seq order, after its cursor: the timer
// ("cursor", "seq"), whose data is the last seq read. Its first run starts at the newest event, so history is not
// posted. The timer ("pr:<url>", "round-<n>") says that round was posted, whatever is read again.
// A conflicting PR (mode `rebase`) names no check: its line ends at the url.
// Thinkers: not covered (it posts CI red and reads no panes).
const N = 7;

function check(snap, mem, now, caps, ctx) {
  const at = mem.get("cursor", "seq");
  const max = ctx.db.prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM events").get().seq;
  const from = at ? Number(at.data) : max;
  if (!at || max > from) mem.set("cursor", "seq", { data: String(max) });
  const actions = [];
  const rows = ctx.db.prepare("SELECT spec, detail FROM events WHERE seq > ? AND kind='integrated' AND json_extract(detail, '$.outcome')='ci_red' ORDER BY seq").all(from);
  for (const row of rows) {
    const { url, round, checks } = JSON.parse(row.detail);
    const subject = `pr:${url}`;
    const cond = `round-${round}`;
    if (mem.get(subject, cond)) continue;
    mem.set(subject, cond, { since: now, stage: 1 });
    const failed = (checks || []).join(", ");
    actions.push({ subject, cond, kind: "post", spec: row.spec, text: failed ? `CI red on ${url}: ${failed}` : `CI red on ${url}` });
  }
  return actions;
}

module.exports = { n: N, check };
