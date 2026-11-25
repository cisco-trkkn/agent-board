# Plain-language policies: Discord commands become versioned engine rules (PCEE stage 7, part D)

Date: 2026-11-25 · Status: approved design (brainstorm on Discord, 2026-11-25 17:20–17:24Z)
Depends on: `docs/superpowers/specs/2026-11-25-engine-desk-design.md` (the desk, its model call and its confirm cards). Queued after it.

## Goal

You set standing rules for the queue from Discord in plain words ("don't merge anything until I approve", "pause at 85%", "no merges after 10 pm"). The desk turns each one into a checked change to `docs/superpowers/engine.json`, which you confirm. The engine enforces it in code from the next spec on.

## Decisions (made with the user, 2026-11-25)

1. A policy covers queue rules plus the guardrails already in engine.json (Q1, option 2). It never covers routing, the protected set, access, permission rules or pushes to main.
2. The desk drafts and you confirm. Running specs keep the version they started on (Q2, option 1).
3. Policies live in `docs/superpowers/engine.json`, in a new `queue` section beside the existing keys (Q3, option 1).
4. The settable keys, the flow and the pinning in §1 to §3, and enforcement, commands, errors and testing in §4 to §6, were approved as presented.

## 1. What a policy can set

engine.json gains `version` (an integer, starting at 1) and a `queue` section:

| Key | Values | Effect |
|---|---|---|
| `queue.integration` | `merge` \| `mr` \| `keep` \| `ask` | Default integration for specs enqueued after the change. |
| `queue.push` | bool | Default push consent for those specs. Never applies to `main` or `master`. |
| `queue.merge_when_green` | bool | For `mr`: merge the PR once CI is green. |
| `queue.merge_hold` | bool | Every merge waits for your tap (§4). |
| `queue.pause_at_weekly_pct` | 50–100, or null | No new dispatch at or above this weekly usage. |
| `queue.quiet_hours` | `{from: "HH:MM", to: "HH:MM", tz, block: "dispatch" \| "merge"}`, or null | No new dispatch (or no merge) inside the window. |
| `queue.order` | `queue` \| `ready_first` | `ready_first`: the next spec is the first pending one whose blockers are all done. |
| `holds` (existing) | add or remove one rule | The engine §13 approval holds. A removal of a default hold needs a second confirm. |
| `retry` (existing) | per-kind `max_attempts`, `timeout_min` | Within the bounds `engine/lib/engine/policy.js` already enforces. |
| `budget` (existing) | `attempts`, `tokens` per spec | Engine §8b. |

The allowlist of settable key paths is code (`engine/lib/desk/policy_keys.js`). Any other key is refused.

## 2. Flow

1. You type a command in the home channel. The desk (code match failing) gets a reading from its model call that names the action `policy_change` with a JSON Patch (RFC 6902) on engine.json and a one-line summary.
2. Code checks the patch: every path is on the allowlist, the result validates against the engine.json schema, and the result differs from the current file.
3. The desk posts a confirm card showing each changed key as before → after, plus your words.
4. On Confirm (the desk's one-time pass, 10 min), the engine writes engine.json with `version + 1`, records a `policy` event (old version, new version, the patch, your words), and commits the file on main, path-scoped: `policy: <your words, at most 72 chars>` with the trailer `Engine-Step: policy:<version>`.

`policy` (current rules with their version), `policy history` (the last 10 `policy` events and their commits) and `policy undo` (a patch back to the previous version, confirmed like any other change) are desk commands matched in code.

## 3. Pinning

Each spec row records `policy_version` when it starts (a new column in `specs`). Its jobs and its integrate step read the rules of that version, kept as rows in a `policies` table (version, json, hash, ts). A confirmed policy change never parks a running spec.

Today the engine parks a spec resumed under a changed engine.json hash. That park now applies only to a **hand edit**: the file's hash differs from the stored hash of its own `version`. A hand edit with no version bump is reported as "engine.json changed outside the desk" and parks as today.

## 4. Enforcement

All in code, on every tick:

- `merge_hold`: integrate stops before the merge step and parks a question card, "merge <spec> (<branch>, <head sha>)?", with options Merge and Keep branch. Merge runs the merge as stored. Keep records `kept <branch>`.
- `pause_at_weekly_pct` and `quiet_hours` with `block: dispatch`: no new job is dispatched. A running job finishes. `status` names the rule that holds the queue. `quiet_hours` with `block: merge` holds only the integrate step.
- `order: ready_first`: the scheduler picks the first pending spec whose `depends_on` (manifest) and blocking specs are done; ties keep queue order.
- `integration` and `push`: the defaults the desk's `enqueue` uses (desk spec §3).

## 5. Errors

| Failure | What happens |
|---|---|
| The model's patch fails the allowlist or the schema | Reply "can't express that as a policy", with the nearest allowed keys. Nothing changes. |
| The main checkout is busy or dirty when the commit runs | The new version is in force at once in the `policies` table, and the commit is retried each tick until it lands (a `policy_commit_pending` event). |
| Two policy changes race | The second confirm finds a version other than the one it was drafted against and replies "policy changed; ask again". |
| `policy undo` at version 1 | "nothing to undo". |

## 6. Testing

- Unit (`engine/test/policy_change*.test.js`): the allowlist and schema checks (valid and invalid patches through a fake model), version bump and pinning, hand-edit detection, each rule's enforcement on the fake backend (merge hold parks and both answers, quiet hours and weekly pause stop dispatch only, ready-first ordering), undo, the commit retry.
- Real-state gate (user): from your phone, set `merge_hold` in plain words, confirm, see the next spec park at its merge, tap Merge, and check `policy history` shows the commit.

## Out of scope

Routing and review settings (the improvement loop owns routing), per-spec overrides, policies for more than one project at once, the project owner (stage 10).
