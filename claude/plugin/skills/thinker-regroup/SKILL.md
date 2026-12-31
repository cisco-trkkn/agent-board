---
name: "thinker-regroup"
description: Thinker only. The ideas round of one idea thread; load it on a `regroup` message in your thread.
---

# Regroup in a thread

The user's message is `regroup` or `regroup: <hint>`: pull ideas forward from the project's inbox now. Ask with
`tmux-ctl discord send` as a numbered list and end your turn; the answer arrives as a message.

1. Read the open ideas (`- [ ]`) in `~/.local/state/agent-board/ideas/<project>.md` (and the old `~/.claude/ideas/`
   file, if there is one). Group related ideas and note any that overlap this thread's work. The group matching the hint
   goes first, marked as the user's pick. No open idea: say so and stop.
2. Ask per group: work on next / park / drop. When the groups do not fit the reply shape, attach them as a `.md` file.
3. Take each "work on next" group through `brainstorming`, one at a time, up to a written spec the user approved.
4. Only when every chosen group has its approved spec, queue the specs in the chosen order, all in one turn, as your
   rules say for one spec (one integration answer each). The engine parks you once a spec is queued, so a spec still in
   brainstorming would wait for a reopen.
5. Mark each idea taken up as `- [x] … → <spec path>` and each dropped one as `- [-] …`. Parked ones stay `- [ ]`.
   Never delete an idea. A new idea that comes up is filed with `tmux-ctl idea <text>`.
