import json, subprocess, sys, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import redact  # noqa: E402
import overview  # noqa: E402

TABLE = json.loads((HERE / "fixtures" / "redact_table.json").read_text())


class RedactTableTest(unittest.TestCase):
    def test_cases(self):
        # mutation: drop the space-flag pattern -> the first two rows keep their values
        for raw, want in TABLE["cases"]:
            self.assertEqual(redact.redact(raw), want, raw)

    def test_keep(self):
        # mutation: remove (?!-) -> "app --token --verbose" changes
        for raw in TABLE["keep"]:
            self.assertEqual(redact.redact(raw), raw)
        self.assertEqual(len(TABLE["cases"]) + len(TABLE["keep"]), 22)

    def test_overview_uses_it(self):
        self.assertIs(overview.redact, redact.redact)

    def test_cli(self):
        out = subprocess.run([sys.executable, "-I", str(HERE.parent / "redact.py")], input="curl --token abc x",
                             capture_output=True, text=True, check=True).stdout
        self.assertEqual(out, "curl --token *** x")


if __name__ == "__main__":
    unittest.main()
