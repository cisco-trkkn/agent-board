"""S3 a: every block of the migration sources has a row in the inventory, and every row has a home or a reason."""
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INVENTORY = ROOT / "docs/superpowers/specs/s3-inventory.md"
BASE = "e00daecb"  # the sources are read as they were here; the rows' line numbers refer to this commit
SK = "claude/plugin/skills"
SOURCES = [
    "claude/orchestrator.md",
    "claude/worker.md",
    f"{SK}/handoff/SKILL.md",
    f"{SK}/queue-mode/SKILL.md",
    f"{SK}/resume-lead/SKILL.md",
    f"{SK}/engine-queue/SKILL.md",
    f"{SK}/remote-discord/SKILL.md",
    f"{SK}/tmux-orchestrator/SKILL.md",
]
# Last source line to check, per source: a block that starts at or before it needs a row. Each inventory task raises
# its source's number (one `DONE["<path>"] = <line>` line under `DONE = {}`); COMPLETE flips to True in the last task, when every source must be covered to its end.
DONE = {}
DONE["claude/orchestrator.md"] = 178
DONE["claude/worker.md"] = 129
DONE["claude/plugin/skills/handoff/SKILL.md"] = 138
DONE["claude/plugin/skills/queue-mode/SKILL.md"] = 71
DONE["claude/plugin/skills/resume-lead/SKILL.md"] = 19
DONE["claude/plugin/skills/engine-queue/SKILL.md"] = 44
DONE["claude/plugin/skills/remote-discord/SKILL.md"] = 76
DONE["claude/plugin/skills/tmux-orchestrator/SKILL.md"] = 101
COMPLETE = True
DESTS = {
    "thinker": "claude/thinker.md",
    "helper": "claude/helper.md",
    "lessons": f"{SK}/lessons/SKILL.md",
    "jobs/implement": "claude/jobs/implement.md",
    "jobs/review": "claude/jobs/review.md",
    "jobs/diagnose": "claude/jobs/diagnose.md",
}
for _name in ("handoff", "queue-mode", "resume-lead", "engine-queue", "remote-discord", "tmux-orchestrator"):
    DESTS[f"skill:{_name}"] = f"{SK}/{_name}/SKILL.md"
MAX_BYTES = {"thinker": 8192, "helper": 3072}

HEADING = re.compile(r"^#{1,6}\s")
BULLET = re.compile(r"^\s*(?:[-*]|\d+\.)\s")
ROW_KEY = re.compile(r"^(\S+):(\d+)$")
HOME_DEST = re.compile(r"^(" + "|".join(re.escape(d) for d in DESTS) + r") § (.+)$")
HOME_REASON = re.compile(r"^(?:engine: |obsolete because |open: )(.{10,})$")
CITED_PATH = re.compile(r"(?<![\w./~-])(?:bin|board|claude|docs|engine|tools)/(?:[\w.-]+/)*[\w-]+(?:\.[\w-]+)*")
# Skills the spec's S3 c section deletes; no row may be homed in the first two. The handoff skill is on that list too,
# and whether it stays is the user's open decision: rows may sit there only while the Summary says so.
DELETED_HOMES = ("skill:queue-mode", "skill:resume-lead")
HANDOFF_CONFLICT = "S3 c deletes the `handoff` skill"
ROW_REF = r"[a-z-]+:\d+"


def units(text):
    """Return (line number, stripped text) for each block: a heading, a bullet, or a paragraph's first line.
    Front matter and fenced code are skipped; a line that continues a block is not a unit."""
    lines = text.split("\n")
    out, fence, prev_blank, start = [], False, True, 0
    if lines and lines[0] == "---":
        start = lines.index("---", 1) + 1
    for n in range(start, len(lines)):
        line = lines[n]
        if line.lstrip().startswith("```"):
            fence, prev_blank = not fence, False
            continue
        if fence:
            continue
        if not line.strip():
            prev_blank = True
            continue
        if prev_blank or HEADING.match(line) or BULLET.match(line):
            out.append((n + 1, line.strip()))
        prev_blank = False
    return out


def source_text(path):
    done = subprocess.run(["git", "show", f"{BASE}:{path}"], cwd=ROOT, capture_output=True, text=True)
    return done.stdout if done.returncode == 0 else (ROOT / path).read_text()


def read_rows():
    """Return (rows, malformed). A row is (path, line, rule, encodes, home); a table line whose first cell looks like
    path:line but does not have exactly four cells is malformed (a '|' inside a cell does it)."""
    rows, malformed = [], []
    if not INVENTORY.exists():
        return rows, malformed
    for line in INVENTORY.read_text().split("\n"):
        if not line.startswith("|"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        m = ROW_KEY.match(cells[0])
        if not m:
            continue
        if len(cells) != 4 or not all(cells):
            malformed.append(line)
            continue
        rows.append((m.group(1), int(m.group(2)), cells[1], cells[2], cells[3]))
    return rows, malformed


def ref(path, n):
    """A row's short name in the Summary: the file's stem, or the skill's directory name for a SKILL.md."""
    p = Path(path)
    return f"{p.parent.name if p.name == 'SKILL.md' else p.stem}:{n}"


def kind(home):
    if home.startswith("obsolete because "):
        return "obsolete"
    if home.startswith(("engine: ", "open: ")):
        return home.split(":")[0]
    return home.split(" § ")[0]


def summary():
    text = INVENTORY.read_text()
    return text.split("\n## Summary\n", 1)[1].split("\n## ", 1)[0]


def part(title):
    """The text under the Summary's `### <title>…` heading."""
    return summary().split(f"\n### {title}", 1)[1].split("\n### ", 1)[0]


def headings(path):
    return {line.lstrip("#").strip() for line in path.read_text().split("\n") if HEADING.match(line)}


class UnitsSplit(unittest.TestCase):
    def test_units_split_blocks(self):
        text = "---\nname: x\n---\n\n# T\n\nPara one\ncontinues\n\n- b1\n  cont\n- b2\n\n```\n- not a unit\n```\n\n1. n1\n\nPara two\n"
        got = [(n, t) for n, t in units(text)]
        self.assertEqual(got, [(5, "# T"), (7, "Para one"), (10, "- b1"), (12, "- b2"), (18, "1. n1"), (20, "Para two")])


class Inventory(unittest.TestCase):
    def test_every_block_has_a_row(self):
        rows, _ = read_rows()
        have = {(p, n) for p, n, *_ in rows}
        checked, missing = 0, []
        for path, last in DONE.items():
            for n, text in units(source_text(path)):
                if n > last:
                    continue
                checked += 1
                if (path, n) not in have:
                    missing.append(f"{path}:{n} {text[:60]}")
        print(f"checked {checked} blocks")
        if DONE:
            self.assertGreater(checked, 0)
        self.assertEqual(missing, [], f"{len(missing)} blocks have no row")

    def test_every_row_names_a_block_once(self):
        rows, _ = read_rows()
        seen, bad = set(), []
        for path, n, *_ in rows:
            ok = path in SOURCES and n in {u for u, _t in units(source_text(path))} and (path, n) not in seen
            seen.add((path, n))
            if not ok:
                bad.append(f"{path}:{n}")
        self.assertEqual(bad, [])

    def test_rows_have_four_cells(self):
        _, malformed = read_rows()
        self.assertEqual(malformed, [])

    def test_every_home_is_valid(self):
        rows, _ = read_rows()
        bad = []
        for path, n, _rule, _enc, home in rows:
            m = HOME_DEST.match(home)
            if m:
                dest = ROOT / DESTS[m.group(1)]
                if dest.exists() and m.group(2) not in headings(dest):
                    bad.append(f"{path}:{n} no heading '{m.group(2)}' in {DESTS[m.group(1)]}")
            elif not HOME_REASON.match(home):
                bad.append(f"{path}:{n} home '{home[:50]}'")
        self.assertEqual(bad, [])

    def test_cited_paths_exist(self):
        rows, _ = read_rows()
        cited, bad = 0, []
        for path, n, _rule, _enc, home in rows:
            if not HOME_REASON.match(home):
                continue
            for p in CITED_PATH.findall(home):
                cited += 1
                if not (ROOT / p).exists():
                    bad.append(f"{path}:{n} cites {p}")
        self.assertGreater(cited, 0)
        self.assertEqual(bad, [])

    def test_summary_lists_the_open_rows(self):
        rows, _ = read_rows()
        want = sorted(ref(p, n) for p, n, _r, _e, home in rows if kind(home) == "open")
        lines = [l for l in part("Open questions").split("\n") if re.match(r"\d+\. ", l)]
        got = sorted(r for l in lines if "Rows: " in l for r in re.findall(ROW_REF, l.split("Rows: ", 1)[1]))
        self.assertEqual(got, want)
        head = re.search(r"### Open questions \((\d+) rows, (\d+) questions\)", summary())
        self.assertEqual((int(head[1]), int(head[2])), (len(want), len(lines)))
        self.assertEqual([int(l.split(".")[0]) for l in lines], list(range(1, len(lines) + 1)))

    def test_summary_lists_the_rows_that_end(self):
        rows, _ = read_rows()
        want = sorted(ref(p, n) for p, n, _r, _e, home in rows if kind(home) == "obsolete")
        text = part("Rules that end")
        groups = re.split(r"(?m)^(?=\*\*)", text)[1:]
        got = []
        for group in groups:
            here = [r for m in re.finditer(rf"(?m)^- ((?:{ROW_REF}(?:, )?)+)", group) for r in re.findall(ROW_REF, m[1])]
            self.assertEqual(len(here), int(re.search(r"\((\d+) rows?\)", group.split("\n")[0])[1]), group.split("\n")[0])
            got += here
        self.assertEqual(sorted(got), want)
        self.assertIn(f"### Rules that end ({len(want)} rows)", summary())

    def test_summary_counts_match_the_rows(self):
        rows, _ = read_rows()
        want = {}
        for *_, home in rows:
            want[kind(home)] = want.get(kind(home), 0) + 1
        table = part("Rows per home")
        got = {m[1]: int(m[2]) for m in re.finditer(r"(?m)^\| `([^`]+)`[^|]*\| (\d+) \|$", table)}
        self.assertEqual(got, want)
        self.assertIn(f"| total | {len(rows)} |", table)
        self.assertIn(f"It has {len(rows)} rows. {want.get('open', 0)} of them are open questions for you and "
                      f"{want.get('obsolete', 0)} say the rule ends.", summary())

    def test_no_row_is_homed_in_a_skill_that_is_deleted(self):
        rows, _ = read_rows()
        self.assertEqual([ref(p, n) for p, n, _r, _e, home in rows if kind(home) in DELETED_HOMES], [])
        kept = sum(kind(home) == "skill:handoff" for *_, home in rows)
        if kept:
            self.assertIn(HANDOFF_CONFLICT, summary(), f"{kept} rows are homed in the handoff skill")

    def test_new_files_stay_in_their_size_targets(self):
        for name, cap in MAX_BYTES.items():
            f = ROOT / DESTS[name]
            if f.exists():
                self.assertLessEqual(f.stat().st_size, cap, f"{f.name} is over {cap} bytes: move the overflow to the lessons skill")

    def test_complete(self):
        if not COMPLETE:
            self.skipTest("S3 a inventory not complete yet")
        for path in SOURCES:
            self.assertGreaterEqual(DONE.get(path, 0), max(n for n, _t in units(source_text(path))), path)
        for dest in DESTS.values():
            self.assertTrue((ROOT / dest).exists(), dest)


if __name__ == "__main__":
    unittest.main()
