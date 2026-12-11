# tier: fast
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import overview  # noqa: E402
import redact  # noqa: E402


class ReexportTest(unittest.TestCase):
    def test_overview_reexports_the_one_redactor(self):
        self.assertIs(overview.redact, redact.redact)
        self.assertIs(overview._REDACT, redact._REDACT)
        self.assertEqual(overview._VALUE, redact._VALUE)


class MaskPemLinesTest(unittest.TestCase):
    def test_table_keeps_the_line_count(self):
        b, e = "-----BEGIN RSA PRIVATE KEY-----", "-----END RSA PRIVATE KEY-----"
        cases = {
            f"a\n{b}\nMIIx\n\nabc\n{e}\nb\n": "a\n***\n***\n***\n***\n***\nb\n",
            f"a\n  key: {b}\n  MIIx": "a\n***\n***",                     # unterminated: runs to the end
            f"{b}\nMIIx\n": "***\n***\n",                               # the final newline adds no line
            f"x {b} MIIx {e} y\nafter": "***\nafter",                     # a whole block on one line
            f"{b}\nAA\n{e}{b}\nBB\n{e}\nafter": "***\n***\n***\n***\n***\nafter",   # two keys, no newline between
            "no key here\nGH_TOKEN=abc123\n": "no key here\nGH_TOKEN=abc123\n",
            "": "",
        }
        # mutation: replace the block with a single *** (as redact_text does) -> the first row loses four lines
        for raw, want in cases.items():
            got = redact.mask_pem_lines(raw)
            self.assertEqual(got, want, raw)
            self.assertEqual(got.count("\n"), raw.count("\n"), raw)


class RedactTextTest(unittest.TestCase):
    def test_table(self):
        cases = {
            '{"token": "abc def", "name": "x"}': '{"token": "***", "name": "x"}',
            '{"GITHUB_TOKEN":"q\\"w","n":1}': '{"GITHUB_TOKEN":"***","n":1}',
            '{"Authorization": "Basic Zm9v"}': '{"Authorization": "***"}',
            '{"api_key": "k9"}': '{"api_key": "***"}',
            # the Bearer entry's \S* takes the closing quote, kept as on main
            'curl -H "Authorization: Bearer abc.def" x': 'curl -H "Authorization: Bearer *** x',
            "Authorization: Basic Zm9vOmJhcg==": "Authorization: Basic ***",
            "Authorization: ApiKey s3cr3tvalue": "Authorization: ***",
            'Authorization: Bearer "s3cr3t"': 'Authorization: Bearer ***',
            "Authorization: Bearer 's3cr3t'": "Authorization: Bearer ***",
            "the token is 9f8e7d6c5b4a39281706f5e4": "the token is ***",
            "password: hunter2hunter2hunter2x9": "password: ***",
            "api key = AbCdEf0123456789xyz": "api key = ***",
            "a\n-----BEGIN RSA PRIVATE KEY-----\nMIIx\nabc\n-----END RSA PRIVATE KEY-----\nb": "a\n***\nb",
            "line one GH_TOKEN=abc123\nline two": "line one GH_TOKEN=***\nline two",
        }
        # mutation: drop the JSON pattern -> the four '{' rows keep their values
        # mutation: drop the Authorization pattern -> the two Authorization: rows keep 'Bearer abc.def' / 'Basic Zm9v…' values
        # mutation: drop the prose pattern -> the 'token is' / 'password:' / 'api key =' rows keep their values
        # mutation: make redact_text call redact() on the whole text instead of per line after the PEM pass -> the PEM row keeps 'MIIx'
        for raw, want in cases.items():
            self.assertEqual(redact.redact_text(raw), want, raw)

    def test_not_secrets_are_untouched(self):
        for raw in ("the token is stale after a restart", "the token-file option", "app --token --verbose",
                    "node --test test/", "zsh tools/tests/all.zsh", '{"name": "token"}'):
            # mutation: drop the 16-char/digit lookahead of the prose pattern -> 'the token is stale…' becomes 'the token is ***…'
            self.assertEqual(redact.redact_text(raw), raw)


if __name__ == "__main__":
    unittest.main()
