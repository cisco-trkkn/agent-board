"""The Python side of the shared contract: every case of config/discord-shape/examples.json (engine/test/discord_shape.test.js runs the same file)."""
import json
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import discord_shape  # noqa: E402

EX = json.loads((Path(__file__).resolve().parents[2] / "config" / "discord-shape" / "examples.json").read_text(encoding="utf-8"))


def X(v):
    """'{{N*TEXT}}' in an example stands for TEXT repeated N times."""
    if isinstance(v, str):
        return re.sub(r"\{\{(\d+)\*(.*?)\}\}", lambda m: m.group(2) * int(m.group(1)), v, flags=re.S)
    if isinstance(v, list):
        return [X(x) for x in v]
    if isinstance(v, dict):
        return {k: X(x) for k, x in v.items()}
    return v


class Examples(unittest.TestCase):
    def test_check(self):
        for e in EX["check"]:
            with self.subTest(e["name"]):
                r = discord_shape.check(X(e["text"]), caps=e.get("caps", "reply"), files=e.get("files"))
                self.assertEqual(r["ok"], e["ok"])
                self.assertEqual([p["code"] for p in r["problems"]], e["codes"])
                for p in r["problems"]:
                    self.assertGreater(len(p["message"]), 20, p["message"])

    def test_format(self):
        for e in EX["format"]:
            with self.subTest(e["name"]):
                self.assertEqual(discord_shape.format(X(e["fields"])),
                                 {"body": e["body"], "thread_parts": e["thread_parts"], "files": e["files"]})

    def test_fit(self):
        for e in EX["fit"]:
            with self.subTest(e["name"]):
                self.assertEqual(discord_shape.fit(X(e["text"]), e["kind"]),
                                 {"body": e["body"], "thread_parts": e["thread_parts"], "files": e["files"]})

    def test_split(self):
        for e in EX["split"]:
            with self.subTest(e["name"]):
                parts = discord_shape.split(X(e["text"]), e["n"])
                self.assertEqual(parts, e["parts"])
                for p in parts:
                    self.assertLessEqual(len(p), e["n"])

    def test_spill(self):
        for e in EX["spill"]:
            with self.subTest(e["name"]):
                r = discord_shape.spill(X(e["text"]), e["limit"])
                self.assertEqual(r["body"], e["body"])
                self.assertEqual(r["overflow"], X(e["text"]) if e["overflow_is_text"] else None)
                self.assertLessEqual(len(r["body"]), e["limit"])

    def test_bodies_in_shape(self):
        for e in EX["format"] + EX["fit"]:
            with self.subTest(e["name"]):
                self.assertLessEqual(len(e["body"]), discord_shape.RULES["post"]["max_chars"])
                self.assertTrue(discord_shape.check(e["body"], caps="post")["ok"])

    def test_code_points(self):
        self.assertTrue(any(p["code"] == "length" for p in discord_shape.check("✅ ok\n" + "🔑" * 1200)["problems"]))
        self.assertFalse(any(p["code"] == "length" for p in discord_shape.check("✅ ok\n" + "🔑" * 1100)["problems"]))

    def test_stdlib_only(self):
        """The reply hook loads this module with python3 -I: it imports nothing from the board."""
        src = (Path(__file__).resolve().parent.parent / "discord_shape.py").read_text(encoding="utf-8")
        imports = set(re.findall(r"^(?:import|from) (\w+)", src, flags=re.M))
        self.assertGreater(len(imports), 0)
        self.assertLessEqual(imports, {"hashlib", "json", "os", "pathlib", "re", "time"})


if __name__ == "__main__":
    unittest.main()
