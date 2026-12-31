#!/usr/bin/env python3
"""A stand-in for Claude Code 2.1.358's trust dialog: draws it, moves the cursor on Up/Down, and on Enter writes the chosen label
to the result file. Usage: fake_trust.py <result file> [<start row, 1 or 2>]."""
import os
import select
import sys
import termios
import tty

OPTIONS = ["No, exit", "Yes, I trust this folder"]
out, cur = sys.argv[1], int(sys.argv[2]) - 1 if len(sys.argv) > 2 else 0


def draw():
    rows = [" Trust this folder?", "", " /home/dana/np-test-nospare", "", " Files here can run code without asking. Learn more", ""]
    rows += [(" ❯ " if i == cur else "   ") + o for i, o in enumerate(OPTIONS)]
    rows += ["", " enter to confirm · esc to cancel"]
    sys.stdout.write("\x1b[H\x1b[2J" + "\r\n".join(rows))
    sys.stdout.flush()


old = termios.tcgetattr(0)
tty.setraw(0)
draw()
keys = b""
while True:
    if not select.select([0], [], [], 60)[0]:
        break
    keys += os.read(0, 64)
    while keys:
        if keys.startswith((b"\x1b[A", b"\x1bOA")):
            cur, keys = max(cur - 1, 0), keys[3:]
        elif keys.startswith((b"\x1b[B", b"\x1bOB")):
            cur, keys = min(cur + 1, len(OPTIONS) - 1), keys[3:]
        elif keys.startswith(b"\r"):
            with open(out, "w", encoding="utf-8") as f:
                f.write(OPTIONS[cur] + "\n")
            termios.tcsetattr(0, termios.TCSADRAIN, old)
            sys.exit(0)
        else:
            keys = keys[1:]
    draw()
