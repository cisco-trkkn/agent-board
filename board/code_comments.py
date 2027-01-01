"""code_comments: which part of a line of a code file is a comment. Used by dream_evidence: a comment proves nothing.

A small scan, not a parser. Where it cannot tell, it takes the text for a comment: that costs a question, while code
taken from a comment could close a pair of memory entries wrongly. It looks at one line at a time (only a block comment
runs on), so a line that opens with a comment mark counts as a comment also inside a string or a here-document.
Python docstrings are strings, not comments."""
import re

# style: (line marks, block pairs, the mark needs a space or a separator before it, backslash escapes in single quotes)
_HASH = (("#",), (), True, False)                 # shells, YAML, TOML, Make: `$#`, `a#b` and `${x#y}` are no comments
_PYTHON = (("#",), (), False, True)
_SLASH = (("//",), (("/*", "*/"),), False, True)
_STYLES = {
    **dict.fromkeys(("sh", "bash", "zsh", "yml", "yaml", "toml", "conf", "cfg", "ini", "rb", "pl", "mk"), _HASH),
    **dict.fromkeys(("py", "pyi"), _PYTHON),
    **dict.fromkeys(("js", "mjs", "cjs", "jsx", "ts", "mts", "cts", "tsx", "go", "rs", "java", "kt", "swift", "c", "h", "cc", "cpp", "hpp",
                     "cs", "scss", "php"), _SLASH),
    "css": ((), (("/*", "*/"),), False, True),
    "tf": (("#", "//"), (("/*", "*/"),), False, True),
    "hcl": (("#", "//"), (("/*", "*/"),), False, True),
    "sql": (("--",), (("/*", "*/"),), False, False),
    "lua": (("--",), (), False, True),
}
_NAMES = {"makefile": _HASH, "dockerfile": _HASH}
_SHEBANG = re.compile(r"#!.*?\b(python|node|deno|bun|bash|zsh|ksh|dash|sh|ruby|perl)[\d.]*\b")


def style_of(name, first_line=""):
    """The comment style of the file `name`, or None for prose, data and unknown files. A file without a known ending
    is judged by its #! line."""
    base = name.rsplit("/", 1)[-1].lower()
    if base in _NAMES:
        return _NAMES[base]
    if "." in base.lstrip("."):
        return _STYLES.get(base.rsplit(".", 1)[-1])
    m = _SHEBANG.match(first_line)
    if not m:
        return None
    return {"python": _PYTHON, "node": _SLASH, "deno": _SLASH, "bun": _SLASH}.get(m.group(1), _HASH)


def _string_end(line, i, escapes):
    """The index after the string that opens at `i`, or i + 1 when it does not close on this line: what follows may
    hold a comment, so an open quote hides nothing."""
    q, j = line[i], i + 1
    while j < len(line):
        if line[j] == "\\" and (q != "'" or escapes):
            j += 2
        elif line[j] == q:
            return j + 1
        else:
            j += 1
    return i + 1


def comment_masks(lines, style):
    """For each line a list with one bool per character: True inside a comment, its marks included."""
    marks, blocks, spaced, escapes = style
    out, closing = [], None
    for line in lines:
        mask, i = [False] * len(line), 0
        start = len(line) - len(line.lstrip())
        while i < len(line):
            end = None
            if closing:
                at = line.find(closing, i)
                end = len(line) if at < 0 else at + len(closing)
                closing = closing if at < 0 else None
            elif any(line.startswith(m, i) for m in marks) and (
                    i == start or not spaced or line[i - 1].isspace() or line[i - 1] in ";|&()"):
                end = len(line)
            else:
                pair = next((b for b in blocks if line.startswith(b[0], i)), None)
                if pair:
                    at = line.find(pair[1], i + len(pair[0]))
                    end = len(line) if at < 0 else at + len(pair[1])
                    closing = pair[1] if at < 0 else None
            if end is not None:
                mask[i:end] = [True] * (end - i)
                i = end
            elif line[i] == "\\":
                i += 2
            elif line[i] in "\"'`":
                i = _string_end(line, i, escapes)
            else:
                i += 1
        out.append(mask)
    return out


def code_holds(line, mask, quote):
    """True when `quote` stands in `line` at least once with a character of code in it. Runs of white space count as
    one space, as in the quotes of dream_judge."""
    text, code = [], []
    for ch, inside in zip(line, mask):
        if ch.isspace():
            if text and text[-1] != " ":
                text.append(" ")
                code.append(False)
        else:
            text.append(ch)
            code.append(not inside)
    flat, at = "".join(text), -1
    while True:
        at = flat.find(quote, at + 1)
        if at < 0:
            return False
        if any(code[at:at + len(quote)]):
            return True
