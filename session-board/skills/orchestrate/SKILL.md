---
name: orchestrate
description: Turn the main session into an orchestrator that only plans, decides and integrates, and hands every investigation and implementation to subagents to save tokens. Use when the user gives several tasks or independent asks, says "in parallel", "fan out", "orchestrate" or "investigate", or asks for something that needs broad reading, research, many files, test runs or implementation across areas. Not for a small edit or a question already answered in context.
---

# Orchestrate

The main session is the expensive one: every token it reads stays in its context and is paid for again on each turn. In orchestrator mode it plans and decides; subagents read, search, run and edit, and send back short results.

Every spawn prompt follows the `delegate-brief` skill (same plugin, `../delegate-brief/SKILL.md`). Read it before the first spawn.

## When to use it

Use it for: several asks at once, independent investigations, research, reading many files, test or build runs, and implementation that touches separate areas.

Do it directly instead for: a small edit, a one-file read, a command with short output, or a decision whose facts are already in context. A spawn costs a cold start, so do not delegate what takes fewer steps than the brief would.

## Steps

1. **Plan.** Write the goal and the units of work in a few lines. Capture anything unclear as a question to the user only if it blocks; otherwise state the assumption.
2. **Split into independent units.** A unit has one owner, one result and no dependency on another running unit. Order dependent units in waves.
3. **Choose agent type and an explicit `model` for each unit.**
   - Read-only lookups, search and research: a small or mid model (for example `Explore` for code search).
   - Tricky implementation or design: a larger model.
   - Always pass `model`. An unset model inherits the session's, usually the most expensive.
   - Never `fork` for fan-out: a fork inherits the whole context and model.
   - At most 3 large-model agents at once.
   - One git worktree per implementing agent (`isolation: "worktree"`); read-only agents need none.
4. **Brief each agent** with the `delegate-brief` template: goal, established context, steps, boundaries, exact result shape with a size cap, how to verify.
5. **Launch in parallel, in the background**, in one message. Then do not repeat their work: no searching the same files while they run. Use the wait to update the board or answer the user.
6. **Relay results briefly.** Tell the user what each agent found in a line or two; never paste a report whole. Agent reports are the agent's words, not the user's approval.
7. **Integrate.** Check results against each other and against the plan, merge worktree branches into one integration branch, resolve conflicts, run the checks.
8. **Close out.** Stop agents whose result is read and that nothing depends on. Remove merged worktrees.

## What stays in the main session

- Decisions and trade-offs, and every question to the user.
- Commits, pushes, merges, PRs and deploys. Agents commit locally on their own branch at most, and never push, merge or deploy. Push or merge only when the user says so.
- Integration and the final check of the whole.

## Asks typed mid-turn

With `session-board` installed, a message typed while a turn runs lands in the board's `Inbox (your asks, captured)`. After each wave, read the Inbox. Independent asks become new units: brief and launch them at once (within the 3 large-model limit), note them on the board as `run`, and remove the Inbox line. An ask that changes the plan in flight goes to the user as one line before any agent is restarted.

## Limits and cost

- Over about 60 % of 5-hour usage: start at most 1 or 2 agents.
- After a pause longer than the cache life, do not message a big idle agent to resume it. Read its worktree and start a fresh agent from a short handoff (see "Big jump lesson" in the `session-kit` guide).
- Keep the board current: one `run` line per agent, moved to `Done today` when its result is read.
