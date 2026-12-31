#!/usr/bin/env python3
"""discord_send.py <project> <thread_key|-> <delete 0|1> <text> <abs file>...: write one post op.

An `idea:` key posts into that idea thread: the thread must be listed in the bridge's idea-threads.json (exit 4), the text
must be in the message shape as for the reply tool's hook (exit 3, the hook's note on stderr), and what was sent is added
to the thread's log.md."""
import json, os, re, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import discord_feed, tc_env

IDEA_KEY = re.compile(r"idea:[a-z0-9][a-z0-9-]{0,29}")

def thread_known(project, key):
    try:
        with open(os.path.join(tc_env.discord_dir(project), "idea-threads.json"), encoding="utf-8") as f:
            return IDEA_KEY.fullmatch(key) is not None and key in json.load(f).values()
    except (OSError, ValueError, AttributeError):
        return False

def refusal(key, text, files):
    """The reply hook's check (claude/plugin/scripts/remote-ask-guard.sh, reply_check) for a send into a thread: the note
    when the text is refused, else None. Same refusal count and sent log; any error allows."""
    if os.environ.get("DISCORD_SHAPE_CHECK") == "0":
        return None
    try:
        import discord_shape
        r = discord_shape.check(text, caps="reply", files=files)
        h = discord_shape.text_hash(text)
        n = discord_shape.refusals(h)
        if r["ok"] or n >= 2:
            writer = os.environ.get("CLAUDE_CODE_SESSION_ID") or key
            discord_shape.log_sent("reply", writer, text, r["ok"], refusals=n, forced=not r["ok"])
            discord_shape.forget_refusals(h)
            return None
        discord_shape.note_refusal(h)
        return discord_shape.note(r["problems"])
    except Exception:   # noqa: BLE001
        return None

def log_thread(project, key, text, files):
    """Append the sent message to the thread's log.md. The post is already queued, so a failed write only warns: an error
    exit would make the thinker send it twice."""
    folder = tc_env.agent_base() / "threads" / project / key.split(":", 1)[1]
    entry = f"## {time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())} thinker\n{text}\n"
    if files:
        entry += f"files: {', '.join(os.path.basename(f) for f in files)}\n"
    try:
        folder.mkdir(parents=True, exist_ok=True)
        with open(folder / "log.md", "a", encoding="utf-8") as f:
            f.write(entry + "\n")
    except OSError as e:
        print(f"send: sent, but not written to the thread's log.md: {e}", file=sys.stderr)

def main(argv):
    project, thread, delete, text, files = argv[0], argv[1], argv[2] == "1", argv[3], argv[4:]
    idea = thread.startswith("idea:")
    if idea:
        if not thread_known(project, thread):
            print(f"send: no idea thread {thread}", file=sys.stderr)
            return 4
        note = refusal(thread, text, files)
        if note is not None:
            print(note, file=sys.stderr)
            return 3
    op = {"op": "post", "text": text, "tier": "progress", "mention_user": False, "files": files}
    if thread != "-": op["thread_key"] = thread
    if delete: op["delete_files"] = True
    discord_feed.outbox_write(tc_env.discord_dir(project), op)
    if idea:
        log_thread(project, thread, text, files)
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
