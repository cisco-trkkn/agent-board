# aged_state.zsh: the aged state of the S1 real runs (Tasks 13 to 17): agent-status records and transcripts for a lead
# and two teammates whose files were last written between yesterday 23:50 and today 00:10. Source it, then call
#   aged_state <home> <state_dir> <tmux server pid> <lead pane> <teammate pane> <teammate pane>
# once the three panes exist (a record names its pane). The records go to <state_dir>/agent-status/, the transcripts to
# <home>/.claude/projects/aged/; board/panes.py reads both.
# The files' mtimes are old; a record's `updatedAt` is now, because panes.py ignores a record older than 45 s
# (paneclass.STATUS_TTL), as the mod's 15 s heartbeat would keep it. A test that runs longer calls aged_touch <state_dir>.
AGED_SIDS=(a9ed0001-0000-4000-8000-00000000lead a9ed0002-0000-4000-8000-0000000mate1 a9ed0003-0000-4000-8000-0000000mate2)

aged_state() {
  python3 - "$@" "${AGED_SIDS[@]}" <<'PY'
import json, os, sys, time, datetime as dt
home, state, server, *rest = sys.argv[1:]
panes, sids = rest[:3], rest[3:]
today = dt.datetime.combine(dt.date.today(), dt.time())
ages = [today - dt.timedelta(minutes=10), today, today + dt.timedelta(minutes=10)]   # 23:50, 00:00, 00:10
status, projects = os.path.join(state, "agent-status"), os.path.join(home, ".claude", "projects", "aged")
os.makedirs(status, exist_ok=True)
os.makedirs(projects, exist_ok=True)
for pane, sid, at in zip(panes, sids, ages):
    stamp, iso = at.timestamp(), at.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    rec = os.path.join(status, sid + ".json")
    with open(rec, "w") as f:
        json.dump({"session_id": sid, "pane": pane, "server": server, "state": "ready", "since": int(stamp), "updatedAt": int(time.time())}, f)
    log = os.path.join(projects, sid + ".jsonl")
    with open(log, "w") as f:
        for d in ({"type": "user", "timestamp": iso, "message": {"role": "user", "content": "Carry on with the task."}},
                  {"type": "assistant", "timestamp": iso, "message": {"role": "assistant", "content": [{"type": "text", "text": "Done."}],
                                                                     "usage": {"input_tokens": 10, "output_tokens": 2}}}):
            f.write(json.dumps(d) + "\n")
    for p in (rec, log):
        os.utime(p, (stamp, stamp))
PY
}

# aged_touch <state_dir>: the three records' heartbeat, their files' mtimes kept old.
aged_touch() {
  python3 - "$1" "${AGED_SIDS[@]}" <<'PY'
import json, os, sys, time
for sid in sys.argv[2:]:
    rec = os.path.join(sys.argv[1], "agent-status", sid + ".json")
    st = os.stat(rec)
    with open(rec) as f:
        d = json.load(f)
    d["updatedAt"] = int(time.time())
    with open(rec, "w") as f:
        json.dump(d, f)
    os.utime(rec, (st.st_atime, st.st_mtime))
PY
}
