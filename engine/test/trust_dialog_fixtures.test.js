// tier: fast
"use strict";
// engine worker folder trust D4-D6: the engine's detection line against real captures of Claude Code's folder-trust
// dialog (engine/test/fixtures/README-trust.md says how they were taken; the dialog fixtures' trust.txt is older).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DIALOG_LINE, shows } = require("../lib/engine/trust");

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

// Claude Code 2.1.358 words the dialog differently (a real capture: tools/tests/fixtures/dialogs/README.md).
const NEW = fs.readFileSync(path.join(__dirname, "..", "..", "tools", "tests", "fixtures", "dialogs", "trust-new.txt"), "utf8");

test("shows: the 2.1.358 dialog, also wrapped narrow", () => {
  assert.equal(shows(NEW), true);
  assert.equal(shows(NEW.replace(/(.{24}) /g, "$1\n")), true);
});

// Mutation: match the new title alone, or title plus option -> a pane quoting them is reported as the dialog.
test("shows: the new title without the rest of the dialog is not the dialog", () => {
  assert.equal(shows("Trust this folder?\n"), false);
  assert.equal(shows("The post asks `Trust this folder?` and offers `Yes, I trust this folder`.\n"), false);
  assert.equal(shows("Trust this folder?\nFiles here can run code without asking.\n"), false);
});

// The same dialog in a worktree or subfolder of a repository: a real capture (trust-repo.txt).
const REPO = fs.readFileSync(path.join(__dirname, "..", "..", "tools", "tests", "fixtures", "dialogs", "trust-repo.txt"), "utf8");
// the home-folder wording is read from the 2.1.358 binary, not captured
const HOME = REPO.replace("Trust this repository?", "Trust this repository and your home folder?")
  .replace(/Yes, I trust this repository$/m, "Yes, I trust this repository and my home folder");

test("shows: the repository wording, captured, and the home-folder wording, also wrapped narrow", () => {
  assert.notEqual(HOME, REPO);
  for (const text of [REPO, HOME]) {
    assert.equal(shows(text), true);
    assert.equal(shows(text.replace(/(.{24}) /g, "$1\n")), true);
  }
});

test("shows: a repository title without the rest of the dialog is not the dialog", () => {
  assert.equal(shows("Trust this repository?\nFiles here can run code without asking.\n"), false);
  assert.equal(shows("The post asks `Trust this repository?` and offers `Yes, I trust this repository`.\n"), false);
});
