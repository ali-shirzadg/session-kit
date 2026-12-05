# Changelog

## 0.3.0 (2026-12-05)

- **One board per project.** The board file is now `boards/<project>-<hash>.json` in the plugin data folder, keyed by the project root (git top level, else the session's folder). The pane, `/board`, Inbox capture, `board-set.py`, `view.py` and idle-compact's prompt all use it; `tools/boardpath.py` prints it. Two sessions in the same project share its board, by design. The old shared `board.json` is copied into the first project opened after the update and renamed `board.legacy.json`, so other projects start empty.
- **Board age in the pane.** The header shows how long ago `"updated"` was set, in the warning colour past 20 minutes, and how many `run` lines have no agent at work.
- **Stale reminder.** `gh pr merge`/`create`, `git push`, `gh release`, `gh run`, background commands, Agent launches and subagent ends mark the board dirty. At the end of a main turn, if `"updated"` has not changed, one line asks for a board update, naming the reasons and how many lines mention the PRs involved; at most every 10 minutes. The mark clears when the `"updated"` stamp changes, not on any write, since Inbox capture writes the file without touching it.
- **Refs and `/board sync`.** A line can carry `"ref": "pr:owner/repo#N"` or `"agent:<id>"` (`board-set.py ... ref=...`). `/board sync` looks them up with `gh` and the session's agent list: merged PRs and finished agents move to Done, closed PRs and failed agents become `you` lines.
- **Live agents.** Subagents at work with no board line are drawn in `Running now`, never stored.
- No Stop-hook gate on board freshness: the reminder asks, it does not block a turn.
- `orchestrate` gains a dispatch gate, wave sizing tied to usage and write-set overlap, batching of mechanical steps, disjoint writers in their own worktrees, a report contract, re-running the decisive check, a blind verifier, a capped fix loop, a per-agent ledger on the board, and the "Ruling" line. `delegate-brief` gains a write-set field, "report and stop" on surprises, no spawning by workers, and the status-first report contract. Both list the sources that shaped them.
- Both plugins and the marketplace move to 0.3.0.

## 0.2.0 (2026-12-05)

- `session-board` ships two new skills. `orchestrate` runs the main session as an orchestrator that only plans, decides and integrates, and hands investigation and implementation to subagents with an explicit model each. `delegate-brief` holds the required shape and a template for every spawn prompt.
- The `session-kit` skill offers orchestrator mode next to the lessons. The guide and two lessons point to the new skills.
- Both plugins and the marketplace move to 0.2.0.

## 0.1.1 (2026-11-16)

- `idle-compact` waits 45 idle minutes, not 15, before the board update and compaction. Every message takes its duration from one constant.
- Inbox capture distils each message with `haiku` instead of `sonnet`: cheaper for a one-line rewrite.

## 0.1.0 (2026-11-03)

First public release.

- `session-board` plugin: the board pane (`/board`), Inbox capture of asks typed while a turn runs, `/board check` for the Monitor section, `/board path`, and the `session-kit` skill with its guide and lessons.
- The board now lives in the plugin data folder (`<config dir>/plugins/data/session-board-session-kit/board.json`), so it survives plugin updates. A board kept inside the plugin folder by earlier copies is moved there once, on the first session start.
- Times are written in the machine's local time zone.
- `idle-compact` plugin: board update and then compaction after 15 idle minutes, the self-compacting `idle-compact:worker` subagent type, and the brief in place of waking a large idle subagent.
- `tools/usage-watch.sh` works with both BSD (macOS) and GNU (Linux) `date`.
- `install.sh --statusline` is now opt-in and never edits settings.
- Both plugins carry an icon and link to this repository.
