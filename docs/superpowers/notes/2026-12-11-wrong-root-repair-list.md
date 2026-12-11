# Wrong-root repair list (read-only, 2026-12-11)

Read from the live state with `python3 board/root_repair.py roots` and `python3 board/root_repair.py list`. Nothing under `~/.local/state/agent-board/` was changed; the context and discover directories were snapshotted with `ls -lT` before and after the read.

## Stored roots

One row per `roots` line. `own` means the stored root is the project's own checkout; `OTHER` means it points at another project's checkout, and the suggested root is the one the project should use.

| project | file | stored root | status | suggested root |
|---|---|---|---|---|
| agent-board | `context/agent-board.dream.json` | `/Users/francisco.ruiz/interiors` | OTHER | `/Users/francisco.ruiz/agent-board` |
| agent-board | `discover/agent-board.json` | `/Users/francisco.ruiz/agent-board` | own | `/Users/francisco.ruiz/agent-board` |
| interiors | `context/interiors.dream.json` | `/Users/francisco.ruiz/interiors` | own | `/Users/francisco.ruiz/interiors` |
| interiors | `discover/interiors.json` | `/Users/francisco.ruiz/interiors` | own | `/Users/francisco.ruiz/interiors` |
| master-gcp-repo | `context/master-gcp-repo.dream.json` | `/Users/francisco.ruiz/master-gcp-repo` | own | `/Users/francisco.ruiz/master-gcp-repo` |
| master-gcp-repo | `discover/master-gcp-repo.json` | `/Users/francisco.ruiz/master-gcp-repo` | own | `/Users/francisco.ruiz/master-gcp-repo` |
| rain | `context/rain.dream.json` | `/Users/francisco.ruiz/rain` | own | `/Users/francisco.ruiz/rain` |
| signal-hub-gcp | `context/signal-hub-gcp.dream.json` | `/Users/francisco.ruiz/signal-hub-gcp` | own | `/Users/francisco.ruiz/signal-hub-gcp` |
| usbank-infra | `context/usbank-infra.dream.json` | `/Users/francisco.ruiz/interiors` | OTHER | `/Users/francisco.ruiz/usbank-infra` |
| usbank-infra | `discover/usbank-infra.json` | `/Users/francisco.ruiz/interiors` | OTHER | `/Users/francisco.ruiz/usbank-infra` |

## Repair list

One section per `<project>.archive.md` in the live context directory. Each lists the entries a wrong-root run archived as stale, with the cited paths checked under the project's right root.

### agent-board

Right root: `/Users/francisco.ruiz/agent-board`. Wrong-root dream runs: 20261205-0501, 20261211-0334. No entry was archived as stale by a wrong-root run.

### interiors

Right root: `/Users/francisco.ruiz/interiors`. No wrong-root dream runs. No entry was archived as stale by a wrong-root run.

### rain

Right root: `/Users/francisco.ruiz/rain`. No wrong-root dream runs. No entry was archived as stale by a wrong-root run.

### signal-hub-gcp

Right root: `/Users/francisco.ruiz/signal-hub-gcp`. No wrong-root dream runs. No entry was archived as stale by a wrong-root run.

### usbank-infra

Right root: `/Users/francisco.ruiz/usbank-infra`. Wrong-root dream run: 20261209-0610. Two restorable entries, both archived 2026-12-09 (restorable: every cited file exists, 2 of 2):

| entry | archived | run | cited path | exists now |
|---|---|---|---|---|
| On the dev branch, plan:dev and apply:dev run automatically (no MR plan, no manual step):… | 2026-12-09 | 20261209-0610 | `terraform/.gitlab-ci-tf.yml` | yes |
| mkdocs build is --strict; docs/superpowers/ is excluded from the site via exclude_docs (f… | 2026-12-09 | 20261209-0610 | `mkdocs.yml` | yes |

## Lead-run steps after merge

These steps change live state, so the lead runs them after this branch is merged. The worker does not run them. Nothing below runs without the user's explicit yes; without a yes, change nothing.

1. Show the user this list, and ask whether to proceed. Wait for the answer.
2. On a yes, repoint the agent-board stored root only: `python3 board/root_repair.py fix-root --root /Users/francisco.ruiz/agent-board agent-board` (the `.dream.json` entry; the `discover` entry is already own).
3. On a separate yes for usbank-infra, which names its rows (the two OTHER roots and the two restorable 2026-12-09 gotchas), run `python3 board/root_repair.py fix-root --root /Users/francisco.ruiz/usbank-infra usbank-infra` and then `python3 board/root_repair.py restore --root /Users/francisco.ruiz/usbank-infra usbank-infra`.
4. Re-run `python3 board/root_repair.py list` and `python3 board/root_repair.py roots` afterwards and report the result to the user.
