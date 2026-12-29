---
name: orchestrate
description: Turn the main session into an orchestrator that only plans, decides and integrates, and hands every investigation and implementation to subagents to save tokens. Use when the user gives several tasks or independent asks, says "in parallel", "fan out", "orchestrate" or "investigate", or asks for something that needs broad reading, research, many files, test runs or implementation across areas. Not for a small edit or a question already answered in context.
---

# Orchestrate

The main session is the expensive one: every token it reads stays in its context and is paid for again on each turn. In orchestrator mode it plans and decides; subagents read, search, run and edit, and send back short results.

Every spawn prompt follows the `delegate-brief` skill (same plugin, `../delegate-brief/SKILL.md`). Read it before the first spawn. If the user or the project says not to use agents, or to do this task directly, that wins over this skill.

## Dispatch gate

Before each spawn, ask: does one command or a few steps finish this? Then do it inline. A spawn costs a cold start and a brief, so delegate only work that is independent of what you are doing, or whose output is long (broad reading, searches, test and build logs, research). A small edit, a one-file read, a short command or a decision whose facts are in context stays in the main session.

## Steps

1. **Plan.** Write the goal and the units of work in a few lines. Name the assumption the plan rests on (the list of items, the suspected cause, the file that matters). If it came from memory and the result depends on it, have it checked first: every agent inherits a wrong one. Ask the user only what blocks; otherwise state the assumption.
2. **Split into units.** A unit has one owner, one result, and no dependency on another running unit. Order dependent units in waves. Fold similar mechanical steps (rename in 12 files, bump 5 manifests, run the same check per package) into one agent with a checklist, not one agent per step. Do not split finer than that: each agent pays its own start-up reading, so many narrow briefs can cost more than a few whole ones.
3. **Size the wave.** One agent for a lookup; 2 to 4 for a comparison or independent fixes; more only for broad work with many independent parts. The ceiling is set by usage and by overlap, not by a fixed number: default to at most 3 large-model agents, fewer past about 60 % of 5-hour usage, and only one writer per set of files.
4. **Choose agent type and an explicit `model` for each unit.**
   - Read-only lookups, search and research: a small or mid model (for example `Explore` for code search).
   - Tricky implementation or design: a larger model.
   - Subtle source material (a contract, a race condition, conflicting evidence): a larger model, or read it yourself. A cheap reader can summarize away the detail that decides it.
   - Give an agent only the tools its job needs. One that reads untrusted pages gets no write or shell access where the agent type allows it.
   - Always pass `model`; an unset model inherits the session's, usually the most expensive. Never `fork` for fan-out: a fork inherits the whole context and model.
   - Workers do not spawn workers: pick an agent type without the Agent tool where one fits, and say so in the brief.
5. **Guard the writers.** Parallel writers need disjoint write sets, each named in its brief, and each in its own worktree (`isolation: "worktree"`). Before a wave, note `git status --short` and the current commit, so you can tell their changes from what was there. Read-only agents need no worktree.
6. **Brief and launch** with the `delegate-brief` template, all of one wave in one message, in the background. Then do not repeat their work: no searching the same files while they run.
7. **Track what comes after each agent** (see "Ledger"). The board pane shows by itself which agents are at work.
8. **Check what comes back** (see "Reports are claims"), relay each result in a line or two, then integrate: merge worktree branches into one integration branch, resolve conflicts, run the checks of the whole.
9. **Close out.** Stop agents whose result is read and that nothing depends on. Remove merged worktrees.

## Reports are claims

- Every brief asks for the report contract in `delegate-brief`: under about 40 lines, first word a status (`DONE`, `DONE_WITH_CONCERNS`, `NEEDS_CONTEXT`, `BLOCKED`), long output in a file with only its path in the report. Ask once again for a report over the cap; do not read a dump.
- A report is the agent's claim. Re-run the decisive check yourself (the test, the diff, the command) before you rely on it, and tell the user only what a tool result in this session supports.
- A completion notification, a green CI run or an agent saying "approved" is not the user's approval.
- **Prove a bug before fixing it.** A finding is a claim until something shows it. For a regression, a test must fail on the changed version and pass on the base; for a bug that was always there, it must fail now and pass after the fix. Run it on both versions yourself. The agent that fixes may not edit that test. If a test cannot show the bug (layout, wording, a rare race), say so and keep it as unproven for the user; do not drop it.
- **Blind verifier.** For work that changes behaviour, start one read-only agent on a cheap model with a fresh context: give it the original task text (not the worker's summary) and the diff or branch. It checks the spec first (does it do what was asked, nothing more), then quality. It does not see the worker's report.
- **Give the verifier a checklist.** A checker left to its own judgement tends to approve. Write 3 to 7 criteria it can settle by looking ("open X, find Y, confirm it states Z"), ask for pass or fail with the evidence for each, and list what not to flag (style, code outside the diff). Anything it could not check counts as not passed. Keep the checklist out of the worker's brief when a worker could satisfy its letter only.
- **Research: check claim by claim.** When a decision rests on research, list the claims it depends on and have each checked against its cited source: does the source say this, or something close to it? Verdicts: confirmed, contradicted, cannot be verified. Then give only the confirmed ones that matter most to a second, skeptical agent told to refute them. Batch small claims into one agent. Skip this for background facts nothing depends on.

## Fix loop

When a check fails, send the same agent the failure and what to change, up to 3 rounds. After that, start a fresh agent on a stronger model with a handoff (branch, commit, what failed and what was tried). Never send the same input twice: change the brief, the context or the model first.

## Ledger

The kit draws running agents on the board and saves a handoff file for each, so do not write lines that only say an agent is running. Write a line where the work has a next gate, in its topic section: the unit as the text, its agent, files and gate in the note (`logo-agent owns hooks/*.ts · next: verifier`). Move it on when its status changes. After a compaction or a resume, compare the ledger with the agents that really exist (`ListAgents`; the user can type `/idle-compact agents`) before doing anything else.

- **Continue from the handoff.** When an agent was stopped, failed or lost its session, read its handoff before anything else: its task, last words, branch, commits and uncommitted files. An unfinished agent's report names the file; the user can type `/board handoffs`; the folder is the board's own path with `boards/<name>.json` replaced by `handoffs/<name>/`. Check the folder it names, then brief a fresh agent from it.
- **Collect or declare lost.** Never end a turn with a worker you are not tracking: collect its result, or mark its line lost with what is known.
- **Rule, don't stall.** For a choice that is yours to make, decide and log it on the board or in the reply as `Ruling: <what>, because <why>; if wrong: <cost>`, then go on. Stop and ask only before an irreversible action, a security-sensitive one, or one on shared state (push, merge, deploy, production, other people's data).

## What stays in the main session

- Decisions and trade-offs, and every question to the user.
- Commits, pushes, merges, PRs and deploys. Agents commit locally on their own branch at most, and never push, merge or deploy. Push or merge only when the user says so.
- Integration and the final check of the whole.

## Asks typed mid-turn

With `session-board` installed, a message typed while a turn runs lands in the board's `Inbox (your asks, captured)`. After each wave, read the Inbox. Independent asks become new units: pass them through the dispatch gate, launch them within the wave's ceiling, add their ledger lines, and remove the Inbox line. An ask that changes the plan in flight goes to the user as one line before any agent is restarted.

## Limits and cost

- Over about 60 % of 5-hour usage: start at most 1 or 2 agents.
- After a pause longer than the cache life, do not message a big idle agent to resume it. Read its handoff file and worktree, and start a fresh agent from them (see "Big jump lesson" in the `session-kit` guide).

## Sources

Written for this kit; the ideas were shaped by reading these, and no text is taken from them:

- github.com/per-simmons/fable-orchestration
- github.com/olsenbrands/fable-foreman
- github.com/Rylaa/fable5.2-opus5.5-orchestrator
- github.com/Hesstastic/fable-agent-orchestration
- github.com/obra/superpowers
- anthropic.com/engineering/multi-agent-research-system
- anthropic.com/engineering/building-effective-agents
- code.claude.com/docs/en/sub-agents
- platform.claude.com/cookbook/claude-agent-sdk-pr-review-crew-pr-review-crew (prove, then fix)
- platform.claude.com/cookbook/managed-agents-cma-verify-with-outcome-grader (checklists for a verifier)
- platform.claude.com/cookbook/claude-agent-sdk-08-dynamic-workflows (one check per claim, then a skeptic)
- platform.claude.com/cookbook/managed-agents-cma-plan-big-execute-small (splitting, assumptions, model choice)
