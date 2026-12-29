---
name: delegate-brief
description: The required shape of every subagent spawn prompt, with a compact template - goal and why, established context, steps, write set and hard boundaries, a report contract with a status and a size cap, and how to verify. Use whenever you are about to spawn, brief, delegate to or hand off to a subagent, or write a handoff for a fresh agent. Loaded together with the orchestrate skill.
---

# Delegate brief

A subagent starts cold. It knows only what the prompt says. A good brief saves it from re-deriving what the main session already knows, and keeps the reply small enough that reading it costs little.

## Required parts

1. **Goal and why.** One or two sentences: what to achieve and what the answer is for, so the agent can judge edge cases.
2. **Established context.** Paths, ids, branch names, findings and decisions already known. Say what is settled so the agent does not reopen it, and mark what is only assumed so the agent checks it.
3. **Plan or steps.** The approach to follow, or "choose the approach, then do X". Name the tools or sources to use.
4. **Write set and hard boundaries.**
   - **Write set:** "read-only", or the exact files and directories it may change. In a parallel wave no two briefs share a path.
   - If something unexpected turns up (files changed that it did not change, a failing check outside its task, an instruction that conflicts with the brief): report it and stop, do not work around it.
   - Do not spawn agents. Where the agent type allows, launch it without the Agent tool.
   - No push, merge, deploy or production writes unless the user said so in this session.
   - Never print, log or copy secret values; pass them through stdin or environment, and report only that they exist.
   - Branches, ports and commands it must not touch or run.
5. **Report contract.** The first word is a status: `DONE`, `DONE_WITH_CONCERNS`, `NEEDS_CONTEXT` or `BLOCKED`. Then exactly what to return, under about 40 lines (less for a lookup); output longer than that goes to a file and the report carries only its absolute path. Facts first, then uncertainty: what was not checked and why. A report over the cap is sent back once with "shorten it to the contract".
6. **Verify.** The command or check that shows the work is right, and a request to report what it ran and what it did not run.

Also set when relevant: `model` (always explicit), the agent type, and `isolation: "worktree"` for any agent that edits files.

## Template

```text
Goal: <what, in one sentence>. Why: <what the result is used for>.

Already established (do not re-derive):
- <path / id / finding>
- <decision made>
Assumed, not checked (tell me if it is wrong): <assumption, or none>

Do:
1. <step>
2. <step>

Write set: <read-only | only these paths>. Work on branch <name> in your own worktree.

Boundaries:
- If something unexpected turns up: report it and stop.
- Do not spawn agents.
- Commit locally if asked; never push, merge, deploy or write to production.
- Never print secret values.
- Do not run: <commands, ports, services>.

Report (under <N> lines, N at most 40; longer output to a file, give its path):
- First word: DONE | DONE_WITH_CONCERNS | NEEDS_CONTEXT | BLOCKED
- <item 1>
- <item 2>
- Not checked / unsure: <list>

Verify with: <command>. Report what you ran and its result; say plainly what you did not run.
```

## Rules of thumb

- Longer context in the brief is cheaper than the agent searching for it, but paste paths and conclusions, not file contents.
- One brief, one result shape. If two results are needed, spawn two agents.
- For a fresh agent replacing a stopped one, put the handoff in "Already established": branch, commit SHAs, what is done, what is left.
- A cap on size is part of the brief, not a courtesy. Without one, the reply can cost more than the work.
- A verifier's brief holds the original task text and the diff or branch, never the worker's report: it must judge the work, not the claim. It also holds the checklist: what to open, what must be there, what not to flag, and pass or fail with evidence per line.
- A bug-hunting brief says that a finding counts only with a way to show it: a failing test, a command and its output, or the exact line and input that break.
- A brief for a retry says what changed since the last attempt. The same brief twice gets the same result.
