"""The one redaction of command text (spec S1 goal 4): run before any length cut, everywhere a command is written or shown.
A value is the rest of its word; one that starts quoted is hidden up to the closing quote (or the end of the line), also in
the '"'"' and '\\'' forms `ps` shows for a quote inside claude's eval '…'. engine/lib/engine/redact.js holds the same table.

redact(cmd)          one line: every PATTERNS entry in order
redact_text(text)    many lines: PEM private-key blocks first (they span lines), then redact() on each line
mask_pem_lines(text) every line of a PEM private-key block becomes ***, so line numbers are kept; run it on a whole
                     file before cutting lines out of it, because a cut-out line of a key is not recognised on its own"""
import re
import sys

_VALUE = r"""(?=\S)(?:'"'"'.*?(?:'"'"'|$)|'\\''.*?(?:'\\''|$)|"(?:\\.|[^"\\])*(?:"|$)|'[^']*(?:'|$))?\S*"""
_FLAGS = "token|password|passwd|secret|api-key|api_key"
PATTERNS = [
    # JSON string values whose key names a secret: "token": "…" -> "token": "***"
    (re.compile(r'("[A-Za-z0-9_-]*(?:token|secret|password|passwd|authorization|api[_-]?key)[A-Za-z0-9_-]*"\s*:\s*)'
                r'"(?:\\.|[^"\\])*"', re.I), r'\1"***"'),
    # an Authorization: header, whatever its scheme
    (re.compile(r"(authorization:\s*(?:(?:bearer|basic|token|digest)\s+)?)(?!(?:bearer|basic|token|digest)\s)[^\s\"'][^\"'\r\n]*", re.I), r"\1***"),
    # prose: a secret word, then is/=/:, then a token-like value (16+ chars with a digit), e.g. "the token is 9f8e…"
    (re.compile(r"\b((?:token|secret|password|passwd|api[ _-]?key)\s*(?:is|=|:)\s*)(?=[A-Za-z0-9_./+=-]*\d)"
                r"[A-Za-z0-9_./+=-]{16,}", re.I), r"\1***"),
    # `--token VALUE`, `--client-secret VALUE`; a following flag is no value; a prefix word (`client-`, `db-`) may precede the flag
    (re.compile(r"(--(?:[a-z0-9_]+-)*(?:" + _FLAGS + r")\s+)(?!-)" + _VALUE), r"\1***"),
    (re.compile(r"(--(?:[a-z0-9_]+-)*(?:" + _FLAGS + r")=)" + _VALUE), r"\1***"),
    # GitHub, AWS, Anthropic, Slack and Discord bot token shapes, anywhere in the line
    (re.compile(r"\b(?:AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_-]{10,}"
                r"|xox[bp]-[A-Za-z0-9-]{10,}|[MNO][A-Za-z0-9_-]{23,25}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,38})"), "***"),
    (re.compile(r"(Bearer\s+)" + _VALUE), r"\1***"),
    (re.compile(r"\b([A-Za-z0-9_]*(?:TOKEN|KEY|SECRET|PASS)[A-Za-z0-9_]*=)" + _VALUE), r"\1***"),
    # up to the last @ of the word: a password may hold @ or /
    (re.compile(r"(://[^/\s:]*:)\S*@"), r"\1***@"),
]
_REDACT = PATTERNS   # the name overview re-exports


def redact(cmd):
    s = str(cmd or "")
    for rx, sub in PATTERNS:
        s = rx.sub(sub, s)
    return s


_PEM = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)", re.S)


_PEM_MARK = re.compile(r"-----(BEGIN|END) [A-Z ]*PRIVATE KEY-----")


def mask_pem_lines(text):
    lines = str(text or "").split("\n")
    inside = False   # an unterminated block runs to the end of the text
    for i, line in enumerate(lines):
        if i == len(lines) - 1 and not line:   # what follows the final newline is not a line
            break
        marks = _PEM_MARK.findall(line)
        if inside or "BEGIN" in marks:
            lines[i] = "***"
        if marks:
            inside = marks[-1] == "BEGIN"
    return "\n".join(lines)


def redact_text(text):
    s = _PEM.sub("***", str(text or ""))
    return "\n".join(redact(line) for line in s.split("\n"))


if __name__ == "__main__":
    sys.stdout.write(redact(sys.stdin.read()))
