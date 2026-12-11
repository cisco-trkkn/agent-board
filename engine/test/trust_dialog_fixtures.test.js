// tier: fast
"use strict";
// engine worker folder trust D4-D6: the engine's detection line against real captures of Claude Code's folder-trust
// dialog (engine/test/fixtures/README-trust.md says how they were taken; the dialog fixtures' trust.txt is older).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DIALOG_LINE } = require("../lib/engine/trust");

const CAPTURES = [
  path.join(__dirname, "fixtures", "trust-dialog.txt"),
  path.join(__dirname, "fixtures", "trust-dialog-hooks.txt"),
  path.join(__dirname, "..", "..", "tools", "tests", "fixtures", "dialogs", "trust.txt"),
];

test("DIALOG_LINE is the dialog's question, not a shorter fragment", () => {
  assert.equal(DIALOG_LINE, "Is this a project you created or one you trust?");
});

for (const file of CAPTURES) {
  test(`DIALOG_LINE is on the captured screen: ${path.basename(file)}`, () => {
    const text = fs.readFileSync(file, "utf8");
    assert.ok(text.includes(DIALOG_LINE), `${path.basename(file)} does not contain ${JSON.stringify(DIALOG_LINE)}`);
  });
}
