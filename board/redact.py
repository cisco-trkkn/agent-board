"""The one redaction of command text (spec S1 goal 4): run before any length cut, everywhere a command is written or shown.
A value is the rest of its word; one that starts quoted is hidden up to the closing quote (or the end of the line), also in
the '"'"' and '\\'' forms `ps` shows for a quote inside claude's eval '…'. engine/lib/engine/redact.js holds the same table."""
import re
import sys

_VALUE = r"""(?=\S)(?:'"'"'.*?(?:'"'"'|$)|'\\''.*?(?:'\\''|$)|"(?:\\.|[^"\\])*(?:"|$)|'[^']*(?:'|$))?\S*"""
_FLAGS = "token|password|passwd|secret|api-key|api_key"
PATTERNS = [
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


def redact(cmd):
    s = str(cmd or "")
    for rx, sub in PATTERNS:
        s = rx.sub(sub, s)
    return s


if __name__ == "__main__":
    sys.stdout.write(redact(sys.stdin.read()))
