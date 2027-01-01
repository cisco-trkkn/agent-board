import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import code_comments as CC  # noqa: E402


def shown(name, *lines, first=""):
    """The lines with every comment character as `~`."""
    masks = CC.comment_masks(list(lines), CC.style_of(name, first))
    return ["".join("~" if m else c for c, m in zip(l, mask)) for l, mask in zip(lines, masks)]


class StyleTest(unittest.TestCase):
    def test_prose_and_data_have_no_comments(self):   # mutation: a default style
        for name in ("README.md", "notes.txt", "a.json", "a.csv", "LICENSE", ".gitignore"):
            self.assertIsNone(CC.style_of(name, "# x"), name)

    def test_a_script_is_known_by_its_first_line(self):
        self.assertEqual(CC.style_of("bin/x", "#!/usr/bin/env zsh"), CC.style_of("x.sh"))
        self.assertEqual(CC.style_of("bin/x", "#!/usr/bin/python3.9 -I"), CC.style_of("x.py"))
        self.assertEqual(CC.style_of("bin/x", "#!/usr/bin/env node"), CC.style_of("x.js"))


class MaskTest(unittest.TestCase):
    def test_python(self):   # mutation: no string scan -> the first line fails
        self.assertEqual(shown("a.py", 'x = "#1"  # one', "    # two", "y = 1# three"),
                         ['x = "#1"  ~~~~~', "    ~~~~~", "y = 1~~~~~~~"])

    def test_shell(self):   # mutation: a # anywhere opens a comment -> the first line fails
        self.assertEqual(shown("a.sh", "n=$# x=${y#z} a#b # c", "echo 'a\\' # d"),
                         ["n=$# x=${y#z} a#b ~~~", "echo 'a\\' ~~~"])

    def test_javascript(self):   # mutation: forget the open block at the end of a line -> the second line fails
        self.assertEqual(shown("a.js", 'f("http://x"); // a', "g(); /* b", "c */ h();", "i(/* d */ 1);"),
                         ['f("http://x"); ~~~~', "g(); ~~~~", "~~~~ h();", "i(~~~~~~~ 1);"])

    def test_an_open_quote_hides_no_comment(self):   # mutation: an unclosed string runs to the end of the line
        self.assertEqual(shown("a.js", "x = /['\"]/; // y"), ["x = /['\"]/; ~~~~"])


class CodeHoldsTest(unittest.TestCase):
    def test_the_second_place_counts_and_spaces_fold(self):   # mutation: look at the first place only
        line = "/* a  b */ a   b"
        [mask] = CC.comment_masks([line], CC.style_of("a.js"))
        self.assertTrue(CC.code_holds(line, mask, "a b"))
        self.assertFalse(CC.code_holds(line, mask, "/* a b */"))
        self.assertFalse(CC.code_holds(line, mask, "c"))


if __name__ == "__main__":
    unittest.main()
