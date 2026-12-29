# Changelog

## 0.4.0 (2026-12-29)

- The board pane lists the subagents at work, with model, time and tokens, read from Claude Code itself. Nobody has to write or remove those lines.
- Every subagent leaves a handoff file: task, last words, branch, commits and uncommitted files. It is saved while the agent runs and when it ends, and also survives a closed session. `/board handoffs` lists them, and Claude is told the path when an agent fails or is stopped.
- `idle-compact`: the brief for a large idle subagent now holds its real task. Before, it held system text in its place. It also names the handoff file.

## 0.3.0 (2026-12-29)

- New `orchestrate` and `delegate-brief` skills in `session-board`: when to hand work to subagents, how to size and brief it, and how to check it. Bugs are proven by a test before they are fixed, verifiers get a checklist, and research a decision rests on is checked claim by claim.
- `idle-compact` tells every compaction what its summary must keep: corrections and limits in the person's own words, open items, exact values and work in progress. Finished work is folded, sections are capped, and the summary names the session board. Subagents get a shorter set. Text typed after `/compact` still wins, and `/idle-compact off` turns the rules off.
- `/board` followed by a word it does not know says so, instead of answering as if it had worked.

## 0.2.0 (2026-12-26)

- Each project has its own board, shared by its sessions and git worktrees. Before, one board was shared by every project. Update both plugins together: `idle-compact` names the board file too.
- `/board import` copies the old shared board into the current project, if that project's board is still empty. Nothing is moved automatically, and the old file is left in place.
- `board-set.py` and `view.py` use the board of the project they run in. `board-set.py` prints the file it wrote.
- The one-time move of a board kept inside the plugin folder (before 0.1.0) is gone.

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
