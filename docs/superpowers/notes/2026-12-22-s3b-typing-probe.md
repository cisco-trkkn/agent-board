# S3 b typing probe

Task 1 of the S3 b threads plan. The question: what happens to the pointer line `[Desk] message: read <file>` that the engine types into a pane, when the session is writing text, running a tool other than Bash, or running a helper, and which transcript row proves the line was taken?

## Setup

- Claude Code 2.1.356, model haiku, no `--channels`, on a scratch tmux server (`tmux -L s3bp-probe -f /dev/null`), cleaned environment, 180x50 pane, started in the repo. The driver sends the line the way `typeLine` does: `send-keys -l <line>`, then `send-keys Enter`. The server is gone: `tmux -L s3bp-probe ls` says `no server running`, and `ps` shows no `s3bp-probe`, `slow_mcp`, `drive.py` or `strand.py` process.
- Raw data: `.superpowers/sdd/2026-12-22-s3b-threads/task-1-raw/` (`drive.py`, `strand.py`, the `*.log` files, `cap/` pane captures and extracted rows, `ptr/` pointer files). Times below are UTC from the driver logs. "Typed" is the driver's `TYPED` time. "Seen +N s" is when the driver read the row from the transcript file, counted from typing. The row's own `timestamp` can be earlier (see `## Taken signal`).
- Trial names: `r` = no pause between the text and Enter (what the engine does today), `g` = a short pause before Enter. The pause length is the `GAP` environment variable of `drive.py`; the logs did not record its value, so this note does not give one.
- "Disturbed" means: a running tool was cancelled or lost its result, the text reply was cut, or the typed line was lost. It does not count a changed closing sentence (see `## Verdict`).

## Writing text

The session was asked to write 200 lines of text with no tool. The line was typed about 5 s into the reply (`text.*.log`).

| Trial | Typed | `enqueue` row seen | `user` row seen | Reply | Disturbed |
| --- | --- | --- | --- | --- | --- |
| r1 | 00:24:13.995 | +0.95 s | +22.35 s | 10769 chars, ends `END-text-1` | no |
| r2 | 00:26:27.488 | +0.33 s | +23.01 s | 11216 chars, ends `END-text-1` | no |
| r3 | 00:29:01.114 | +0.62 s | +19.83 s | 9255 chars, ends `END-text-1` | no |
| g1 | 00:31:33.267 | +0.91 s | +25.86 s | 12812 chars, ends `END-text-1` | no |
| g2 | 00:34:10.734 | +0.66 s | +23.04 s | 11187 chars, ends `END-text-1` | no |
| g3 | 00:36:39.239 | +0.61 s | +21.81 s | 10710 chars, ends `END-text-1` | no |

In each trial the row order is `queue-operation enqueue`, the reply (`end_turn`), `queue-operation dequeue`, then a `user` row (`promptSource: "queued"`), then a `Read` of the pointer file. The line waits until the reply is finished and starts the next turn. That is a pass: the reply ends intact, and the line is not lost.

A variant, text and then a Bash `sleep 5` in the same turn (`textthen.*.log`, six trials): the text reply was complete in all six (9480 to 12133 chars). In five the line was absorbed after the Bash result (`enqueue` +0.6 s, then `remove` plus an `attachment` row at +27 to +32 s) and the pointer file was read in the same turn. In the sixth (`textthen.r1`) the text stayed in the input box (see `## Queued on screen`).

## Other tools

Read on a large file: the session read three files of about 53 KB each (about 1,000 lines), one `Read` call per message (`read.*.log`).

| Trial | Typed | `enqueue` row seen | line absorbed (`attachment queued_command`) seen | Disturbed |
| --- | --- | --- | --- | --- |
| r1 | 00:24:05.332 | +1.13 s | +3.67 s | no: three big reads and the pointer read all completed, final reply `read done read-1` |
| r2 | 00:26:20.153 | none | none: text stayed in the input box; the turn ended at 00:26:23; a lone Enter at about 00:26:30 gave a `user` row (+14.59 s) | no |
| r3 | 00:28:53.382 | +0.32 s | +1.86 s | no |
| g1 | 00:31:25.640 | +1.17 s | +3.23 s | no |
| g2 | 00:34:02.176 | +0.61 s | +2.16 s | no |
| g3 | 00:36:31.522 | +0.89 s | +2.18 s | no |

A slow non-Bash tool: an MCP tool that waits 12 s (`mcp.log`, `slow_mcp.py`, three trials). The line is typed while the tool runs.

| Trial | Typed | `enqueue` row seen | line absorbed seen | Disturbed |
| --- | --- | --- | --- | --- |
| mcp-1 | 00:13:28.597 | +2.24 s | +12.01 s (when the tool returned) | no: tool result `waited mcp-1` arrived, pointer file read |
| mcp-2 | 00:13:50.063 | +0.35 s | +12.50 s | no |
| mcp-3 | 00:14:13.193 | +0.31 s | +12.05 s | no |

What is missing: WebFetch and Grep.
- WebFetch: the haiku session had no WebFetch of its own; it went through the Agent tool (`webfetch.log`, "WebFetch is not available directly"). In all three trials the turn had already ended when the line was typed (`user` row +0.30 to +0.55 s), so these three do not test a line typed while a tool runs. They are not counted.
- Grep returns in milliseconds, so a line cannot be typed while it runs.
- No further trials were run. The slow MCP tool stands in as the third non-Bash tool.

## Starting a helper

The Agent tool starts a haiku helper that runs `sleep 20`. The session returns control while the helper runs in the background. First run, `agent.log`, line typed about 7 s after the task:

| Trial | Typed | `enqueue` row seen | line absorbed seen | Disturbed |
| --- | --- | --- | --- | --- |
| agent-1 | 00:07:38.436 | +0.41 s | +0.92 s | no: pointer file read at +2.18 s, helper kept running |
| agent-2 | 00:07:57.828 | +0.30 s | +1.32 s | no |
| agent-3 | 00:08:35.289 | +0.68 s | +0.94 s | no |

In this run the helpers' completions were reported late: trial 2's final reply read `agent done agent-1` and `agent done agent-2` together, because helper 1's notification arrived in trial 2's turn. That is overlap between my trials, not a lost line.

A second run, `agent.v2.log`, gave the same on three more trials, in two of the three states:
- `agent-1` was typed while the session waited for the helper (a `Yield` tool result): `enqueue` +0.65 s, the turn ended, `dequeue`, a `user` row at +3.21 s, and the file was read.
- `agent-2` and `agent-3` were typed with the pane at its prompt while the helper ran in the background: a `user` row at +0.70 s and +0.68 s. The helper's notification then started its own turn and the reply `agent done agent-N` was written in all three.

## Taken signal

The line is taken when a transcript row (`~/.claude/projects/<project>/<session>.jsonl`) holds the pointer path. `<S>` below stands for the scratch folder.

**Pane at its prompt.** One row, `type: "user"`, `promptSource: "typed"`, text content. It was in the file within 0.6 s of typing in 3 of 3 trials (`cap/prompt-1..3.rows.jsonl`; the row timestamps are 00:06:38.721, 00:06:48.533 and 00:06:58.461; the driver log of this run was not kept, so 0.6 s is the earlier teammate's reading of the same files).

```json
{"parentUuid":"b606fd4d-e0b3-4156-b497-1b6889457d59","isSidechain":false,"promptId":"4631b6c8-a768-488d-9745-b6e35f0092ad","type":"user","message":{"role":"user","content":"[Desk] message: read <S>/ptr/prompt-1.md"},"uuid":"9ecef1e8-0e5c-43bf-bd24-3b3977ac8d5e","timestamp":"2026-12-23T00:06:38.721Z","permissionMode":"auto","origin":{"kind":"human"},"promptSource":"typed","turnOrigin":"human","turnPromptId":"4631b6c8-a768-488d-9745-b6e35f0092ad","turnPosition":{"promptIndex":1,"turnIndex":1},"userType":"external","entrypoint":"cli","cwd":"~/agent-board","sessionId":"f2958e21-0ffb-42f8-be74-2ef0b894c7ff","version":"2.1.356","gitBranch":"main","dataFlowOn":true}
```

**Mid-turn.** The line shows up in up to three steps.

1. At once, +0.3 to +1 s (one trial +2.2 s), a `queue-operation` row with `operation: "enqueue"` and the line as `content`:

```json
{"type":"queue-operation","operation":"enqueue","timestamp":"2026-12-23T00:13:50.266Z","sessionId":"8d5a839b-56cf-4433-b7ad-77f500596489","content":"[Desk] message: read <S>/ptr/mcp-2.md"}
```

2. Which row then holds the line depends on what the session is doing.
   - A tool is running (Read, MCP tool, Bash, Agent): when the tool returns, a `queue-operation` row with `operation: "remove"`, `reason: "absorbed_mid_turn"`, and an `attachment` row of type `queued_command` appear (1 to 3 s later for Read and the Agent tool, 12 s for the 12 s MCP tool, 27 to 32 s for the Bash sleep after the text). There is no `user` row. The attachment's own `timestamp` is the time of typing, even though it is written to the file at the time of the `remove`.

```json
{"type":"queue-operation","operation":"remove","timestamp":"2026-12-23T00:14:01.941Z","sessionId":"8d5a839b-56cf-4433-b7ad-77f500596489","content":"[Desk] message: read <S>/ptr/mcp-2.md","reason":"absorbed_mid_turn","commandUuid":"7f036cbd-3b1b-4393-8a34-6a2777060bac","deliveryId":"e91ee8ce-9711-49c7-b3f2-437ede097d6f"}
```

```json
{"parentUuid":"b65f618b-5047-4008-b7d3-ffee77b07409","isSidechain":false,"attachment":{"type":"queued_command","prompt":"[Desk] message: read <S>/ptr/mcp-2.md","source_uuid":"7f036cbd-3b1b-4393-8a34-6a2777060bac","delivery_id":"e91ee8ce-9711-49c7-b3f2-437ede097d6f","commandMode":"prompt","origin":{"kind":"human"},"timestamp":"2026-12-23T00:13:50.153Z","humanTurn":true},"type":"attachment","uuid":"2ae17e32-204c-4442-bb30-a09265e36605","timestamp":"2026-12-23T00:13:50.153Z","rendered":[{"content":"<system-reminder>\nThe user sent a new message while you were working:\n[Desk] message: read <S>/ptr/mcp-2.md\n\nThis is how Claude Code surfaces messages the user sends mid-turn \u2014 within the running turn, often alongside the next tool result, rather than as a separate conversation turn. Address the message above as you continue this turn.\n</system-reminder>"}],"renderedRole":"system","session_id":"8d5a839b-56cf-4433-b7ad-77f500596489","userType":"external","entrypoint":"cli","cwd":"~/agent-board","sessionId":"8d5a839b-56cf-4433-b7ad-77f500596489","version":"2.1.356","gitBranch":"main","dataFlowOn":true}
```

   - The session is writing a text reply: the reply ends, a `dequeue` row follows, and then a `user` row with `promptSource: "queued"` is written. Seen +19.8 to +25.9 s after typing in the six text trials (the length of the reply):

```json
{"parentUuid":"f5135c5b-e61e-4cbc-9dfe-9f7019406b3a","isSidechain":false,"promptId":"3286f9a2-0802-49da-b16e-8616ffb0a1ff","type":"user","message":{"role":"user","content":"[Desk] message: read <S>/ptr/textr1-1.md"},"uuid":"529210e9-d6ed-4fa5-a886-efcb293f56cf","timestamp":"2026-12-23T00:24:35.991Z","permissionMode":"auto","origin":{"kind":"human"},"promptSource":"queued","sentAtMs":1797985454382,"turnOrigin":"human","turnPromptId":"3286f9a2-0802-49da-b16e-8616ffb0a1ff","turnPosition":{"promptIndex":2,"turnIndex":2},"userType":"external","entrypoint":"cli","cwd":"~/agent-board","sessionId":"d4a2991b-430e-4f4a-b262-cc9a97ad2311","version":"2.1.356","gitBranch":"main","dataFlowOn":true}
```

A watcher should therefore look for the pointer path in a `user` row, in an `attachment` row (`queued_command`), or in a `queue-operation` row; `enqueue` alone means queued, not yet read by the model. The `Read` tool call of the pointer file followed the taking row within about 1 to 3 s in every trial where the line was taken.

## Queued on screen

While the line waits (captures `cap/*.queued.txt`, 3 s after typing), the pane shows, above the input box, the typed line with `⎿  Queued · ctrl+x ctrl+s to send now`, and the input box itself reads `Press up to edit queued messages`. Example, `cap/textr1-1.queued.txt`:

    ❯ [Desk] message: read <S>/ptr/textr1-1.md
      ⎿  Queued · ctrl+x ctrl+s to send now
    ────────────────────────────────────────
    ❯ Press up to edit queued messages
    ────────────────────────────────────────
      Haiku 5.5 · ctx 10% · 5h 24%
      ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt

If the tool returns quickly (Read, Agent), the line is already absorbed by the 3 s capture and the box is empty (`❯`).

**Unsent text.** In two of the nine first lines typed with no pause (`read.r2`, `textthen.r1`) the text did not queue. It stayed in the input box (`cap/readr2-1.queued.txt`, `cap/textthenr1-1.queued.txt`): the line after `❯` with no `Queued` line and no `enqueue` row. The turn ran on and finished intact. A second Enter alone, with nothing retyped, submitted it both times (`lone_Enter_submits=True`; `user` row at +14.59 s and +112.45 s after typing). With a short pause between the text and Enter the count was 0 of 9.
- 0/9 against 2/9 is a hint, not proof.
- Twelve more no-pause trials in `strand-*.log` (`strand.py`, text and Read, two per session) had 0 stranded, so over all 21 no-pause lines it is 2 of 21.
- Task 14 should use both: the pause between text and Enter, and a lone Enter as the first retry when the line is still in the box.

## Verdict

typing holds.

- No case lost a line once a lone Enter was allowed as the retry, and no case cut a reply or cancelled a tool. A line typed while text is written waits for the reply to end, and the reply ends intact.
- One effect the lead should know about: when the line is absorbed mid-turn, the session sometimes answers it in place of the closing sentence the original task asked for. In the MCP trials the final reply was `2 + 3 = 5`, not `waited mcp-N` (3 of 3). In the text-then-Bash trials two of six lack the final `END-textthen-1` (`textthen.r2`, `textthen.g2`). The tools and the work were complete; only the closing line of the original reply differed. The test prompts said "reply only: X", which a newer instruction can outrank. A thinker must not rely on the exact closing words of a turn that was interrupted by a typed line.
