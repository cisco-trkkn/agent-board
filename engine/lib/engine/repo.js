"use strict";
// The project's repo (engine git safety goal 6): the real path of the git common dir of the checkout the engine was
// started or first enqueued in, stored as settings row `repo`. Written only with a `repo_recorded` event, so a rebuild
// replays it. Worktrees of one repo share the common dir, so each of them passes.
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const { tx, put, event } = require("./db");

function commonDir(dir) {
  const r = cp.spawnSync("git", ["-C", dir, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" });
  if (r.error || r.status !== 0) return null;
  try { return fs.realpathSync(r.stdout.trim()); } catch (_) { return null; }
}
// A common dir as the user knows it: `<checkout>/.git` is shown as the checkout.
const shown = (common) => (path.basename(common) === ".git" ? path.dirname(common) : common);
function stored(db) {
  const r = db.prepare("SELECT value FROM settings WHERE key='repo'").get();
  return r ? r.value : null;
}
function record(db, common, by, now = Date.now() / 1000) {
  tx(db, () => {
    const row = { key: "repo", value: common, updated_at: now };
    put(db, "settings", row);
    event(db, { kind: "repo_recorded", ts: now, rows: [{ table: "settings", row }], repo: common, by, text: `repo ${shown(common)} (${by})` });
  });
}
// null when `dir` is in the stored repo, recording it first when none is stored (unless `save` is false); else
// {here, stored} (here null outside git).
function check(db, dir, by, { save = true } = {}) {
  const here = commonDir(dir);
  const have = stored(db);
  if (!here) return { here: null, stored: have };
  if (!have) { if (save) record(db, here, by); return null; }
  return have === here ? null : { here, stored: have };
}

module.exports = { commonDir, shown, stored, record, check };
