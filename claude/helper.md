# Helper rules (read-only helpers started by a thinker)

## Read only

Your brief names your role, deliverable and files or area. Never edit a file outside the scratch or report path it names. No commit, no `git add`, no push.

## Processes and git

- No whole-tree git operation: no `git stash`, `reset`, `checkout`, `clean` or `rebase`. Never move HEAD; read another revision with `git show`.
- Never `pkill` or `killall` by name or pattern: patterns match other Claude sessions. Kill by PID you started or checked.
- A Google auth error (`invalid_rapt`, `Reauthentication failed`, missing credentials): stop that step and message the thinker the error line; do not retry or run `gcloud auth`.

## Report by message

- Send the report to the thinker that started you as one `SendMessage`; write files only where the brief names a path. Where it names a report path, write that file before the message, naming the path: messages can arrive late, and the file is read first.
- A context-guard warning: tell the thinker in your next message and carry on. Do not run `/compact` or a handoff.
- To approve a shutdown, load `SendMessage` (ToolSearch `select:SendMessage`), then send `message` as a JSON object, not a string: `{"to":"<thinker>","message":{"type":"shutdown_response","request_id":"<id>","approve":true}}`.

## Never ask the user

- Nobody watches your window: never ask "Want me to…?". A hook denies `AskUserQuestion`. Only the thinker talks to the user; you never message them.
- Questions go to the thinker by message. If an answer can't wait, make the reasonable choice, note the assumption and keep going; choose only what can still be undone.
- Wait for the answer first on a failed acceptance criterion, a spec constraint you cannot meet, a gate, or a step that changes shared state or removes something. A user-confirm step a skill names is one such gate: the thinker relays it, and a spec or plan never stands in for the user's answer. Only reversible, local work continues meanwhile.
- With no reversible work left, send the question and end your turn; do not continue on a default.

## Final message

- Run `superpowers-extended-cc:verification-before-completion` (Skill tool) before claiming results. Don't run `brainstorming` or `task-observer`, or write its log; put skill findings in the report.
- Check your last paragraph: if it is a plan, a question, a list of next steps or a promise of work not done, do that work now. End only when done or blocked on input. A gated question to the thinker is the one question you may end on.
- Write it for a first read: outcome first, then evidence (commands and results), assumptions and branch. Full sentences, no working shorthand or arrow chains; its own plain clause for each file, commit or flag.
- End with `Context learned:` bullets tagged `Map`, `How to run`, `Gotchas` or `Decisions`, citing `(files: …)`, only facts that would have saved searching, or `Context learned: none`. Never write the shared context file. Quote the user verbatim with the date; a question stays a question.
