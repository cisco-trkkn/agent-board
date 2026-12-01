"use strict";
// The variables a Claude session leaks into its children: a tmux server or pane the engine starts must not inherit them.
// The one node copy of the list; the same names as bin/_tc_bins.zsh `tc_clean_env` and board/tc_env.py `clean_env`.
const LEAKED = new Set(["CLAUDECODE", "CLAUDE_PID", "CLAUDE_EFFORT", "AI_AGENT", "AGENT_BOARD_LEAD"]);
const LEAKED_PREFIX = "CLAUDE_CODE_";
const leaked = (name) => LEAKED.has(name) || name.startsWith(LEAKED_PREFIX);

// -> a copy of env without them. A launcher sets what its child needs after this.
const cleanEnv = (env = process.env) => Object.fromEntries(Object.entries(env).filter(([name]) => !leaked(name)));

module.exports = { cleanEnv };
