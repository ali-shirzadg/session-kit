---
name: delegate-brief
description: The required shape of every subagent spawn prompt, with a compact template - goal and why, established context, steps, hard boundaries, an exact result shape with a size cap, and how to verify. Use whenever you are about to spawn, brief, delegate to or hand off to a subagent, or write a handoff for a fresh agent. Loaded together with the orchestrate skill.
---

# Delegate brief

A subagent starts cold. It knows only what the prompt says. A good brief saves it from re-deriving what the main session already knows, and keeps the reply small enough that reading it costs little.

## Required parts

1. **Goal and why.** One or two sentences: what to achieve and what the answer is for, so the agent can judge edge cases.
2. **Established context.** Paths, ids, branch names, findings and decisions already known. Say what is settled so the agent does not reopen it.
3. **Plan or steps.** The approach to follow, or "choose the approach, then do X". Name the tools or sources to use.
4. **Hard boundaries.**
   - Read-only, or the exact files and directories it may change.
   - No push, merge, deploy or production writes unless the user said so in this session.
   - Never print, log or copy secret values; pass them through stdin or environment, and report only that they exist.
   - Branches, ports and commands it must not touch or run.
5. **Result shape.** Exactly what to return, in what format, under a size cap ("return only X, under 20 lines; no file dumps; paths absolute"). Ask for facts first, then uncertainty: what was not checked and why.
6. **Verify.** The command or check that shows the work is right, and a request to report what it ran and what it did not run.

Also set when relevant: `model` (always explicit), the agent type, and `isolation: "worktree"` for any agent that edits files.

## Template

```text
Goal: <what, in one sentence>. Why: <what the result is used for>.

Already established (do not re-derive):
- <path / id / finding>
- <decision made>

Do:
1. <step>
2. <step>

Boundaries:
- <read-only | may edit only: paths>. Work on branch <name> in your own worktree.
- Commit locally if asked; never push, merge, deploy or write to production.
- Never print secret values.
- Do not run: <commands, ports, services>.

Return only (under <N> lines):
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
