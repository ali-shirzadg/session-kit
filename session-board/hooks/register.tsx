import { atom, read, update } from 'claude-code'
import type { Color, EngineInterface, Register } from 'claude-code'

import type { BoardItemState, Live } from '../types'
import { EMPTY, applyCheck, arrange, countOf, hiddenDone, parseBoard, parseCheck, visibleItems } from './board'
import { capture, worthCapturing } from './inbox'
import { boardPath, ensureBoard, localStamp } from './paths'
import type { Outcome } from './stale'
import { REMIND_MS, STALE_MS, ageText, applySync, bashReason, orphanRuns, reminder, stampMs, withLiveAgents } from './stale'

const PANE = 'session-board'
const TITLE = 'Session board'
const POLL_MS = 3000
const CHECK_MS = 120_000
const board = atom({ plugin: 'session-board', key: 'board' } as const, EMPTY)
const live = atom({ plugin: 'session-board', key: 'live' } as const, { agents: [], now: 0 } as Live)
const AT_WORK = new Set(['running', 'pending'])

const MARKS: Record<BoardItemState, { glyph: string; color: Color }> = {
  run: { glyph: '▶', color: 'success' },
  you: { glyph: '●', color: 'warning' },
  todo: { glyph: '○', color: 'text' },
  date: { glyph: '◇', color: 'suggestion' },
  watch: { glyph: '~', color: 'subtle' },
  done: { glyph: '✓', color: 'inactive' },
}

// The counts drawn under the title, in this order: what needs the person
// first, then what is moving, then what is only watched.
const SUMMARY: readonly BoardItemState[] = ['you', 'run', 'todo', 'date', 'watch']
const SUMMARY_WORDS: Record<BoardItemState, string> = {
  run: 'running',
  you: 'need you',
  todo: 'to do',
  date: 'dated',
  watch: 'watching',
  done: 'done',
}

// The file's modification time as last read, and the problem last shown, so a
// poll that finds nothing new writes nothing and redraws nothing.
let seenMtimeMs = -1
let shownProblem: string | undefined
let isReading = false
// The board file's absolute path, resolved once per load.
let boardFile: string | undefined
// Something happened that usually changes the board: why, and the board's
// `updated` stamp at the time. Cleared when that stamp moves.
let dirty: { stamp: string; reasons: string[] } | undefined
let remindedAt = -Infinity

async function pathOf($: EngineInterface): Promise<string> {
  boardFile ??= await boardPath($)

  return boardFile
}

async function refresh($: EngineInterface, isForced = false): Promise<void> {
  if (isReading) return
  isReading = true
  try {
    let path = 'the board file'
    let problem: string
    try {
      path = await pathOf($)
      const { mtimeMs } = await $.fs.stat(path)
      if (!isForced && mtimeMs === seenMtimeMs) return
      seenMtimeMs = mtimeMs
      const next = parseBoard(await $.fs.read(path))
      if (dirty !== undefined && next.updated !== dirty.stamp) dirty = undefined
      shownProblem = undefined
      await update($, board, () => next)

      return
    } catch (error) {
      problem = `${path}: ${error instanceof Error ? error.message : String(error)}`
    }
    if (problem === shownProblem) return
    shownProblem = problem
    await update($, board, current => ({ ...current, problem }))
  } finally {
    isReading = false
  }
}

// The agents at work and the current minute, stored only when either changed,
// so the pane's age and auto lines follow without a redraw every poll.
async function look($: EngineInterface): Promise<void> {
  const agents = (await $.agent.list())
    .filter(a => AT_WORK.has(a.status))
    .map(a => ({ id: a.id, label: a.description || a.name || a.type }))
  const now = Math.floor((await $.clock.now()) / 60_000) * 60_000
  const was = await read($, live)
  if (was.now !== now || JSON.stringify(was.agents) !== JSON.stringify(agents)) await update($, live, () => ({ agents, now }))
}

async function markDirty($: EngineInterface, reason: string): Promise<void> {
  dirty ??= { stamp: (await read($, board)).updated, reasons: [] }
  if (!dirty.reasons.includes(reason)) dirty.reasons.push(reason)
}

// One line into the main conversation, at most every REMIND_MS, while the
// board's stamp has not moved since the first reason.
async function remind($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  if (dirty === undefined || now - remindedAt < REMIND_MS) return
  const { updated, sections } = await read($, board)
  if (updated !== dirty.stamp) return
  remindedAt = now
  await $.session.append({ message: { type: 'user', content: [{ type: 'text', text: reminder(dirty.reasons, sections) }] } })
}

/**
 * Looks up every line's `ref`: a pull request through `gh pr view`, an agent
 * through `$.agent.list()`. Merged or finished lines become done; closed,
 * failed or stopped ones become `you` lines. Answers one line.
 */
async function sync($: EngineInterface): Promise<string> {
  const path = await pathOf($)
  const refs = parseBoard(await $.fs.read(path)).sections.flatMap(s => s.items.flatMap(i => (i.ref ? [i.ref] : [])))
  const agents = new Map((await $.agent.list()).map(a => [a.id, a.status]))
  const outcomes = new Map<string, Outcome>()
  const failed: string[] = []
  for (const ref of refs) {
    if (ref.kind === 'agent') {
      const status = agents.get(ref.id)
      if (status === 'completed') outcomes.set(`agent:${ref.id}`, { state: 'done', note: 'agent finished' })
      if (status === 'failed' || status === 'killed') outcomes.set(`agent:${ref.id}`, { state: 'you', note: `agent ${status}: read its result` })
      continue
    }
    const key = `pr:${ref.repo}#${String(ref.number)}`
    if (outcomes.has(key)) continue
    const run = await $.process.run(['gh', 'pr', 'view', String(ref.number), '--repo', ref.repo, '--json', 'state', '--jq', '.state'], { timeoutMs: 30_000 })
    const state = run.stdout.trim()
    if (run.exitCode !== 0) failed.push(key)
    else if (state === 'MERGED') outcomes.set(key, { state: 'done', note: 'merged' })
    else if (state === 'CLOSED') outcomes.set(key, { state: 'you', note: 'closed without merging' })
  }
  const { text, changed } = applySync(await $.fs.read(path), outcomes, localStamp())
  if (changed > 0) await $.fs.write(path, text)
  await refresh($, true)

  return `Synced ${String(refs.length)} refs: ${String(changed)} lines changed.${failed.length > 0 ? ` gh failed for ${failed.join(', ')}.` : ''}`
}

/**
 * Runs the board's `check` command line and writes what it found into the
 * monitor section; answers with one line saying what happened.
 */
async function runCheck($: EngineInterface): Promise<string> {
  const path = await pathOf($)
  const { check } = parseBoard(await $.fs.read(path))
  if (check === undefined) {
    return `No check set: add "check": "<command line>" to ${path} (it prints a JSON array of lines).`
  }
  const run = await $.process.run(['bash', '-c', check], { timeoutMs: CHECK_MS })
  if (run.exitCode !== 0) {
    return `Check failed (exit ${String(run.exitCode)}): ${run.stderr.trim().slice(0, 300)}`
  }
  const found = parseCheck(run.stdout)
  const stamp = localStamp()
  await $.fs.write(path, applyCheck(await $.fs.read(path), found, stamp))
  await refresh($, true)

  return `Monitor checked ${stamp}: ${String(found.length)} lines.`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'board',
      description: 'Show the session board; "/board check" refreshes the monitor lines, "/board sync" settles lines by their refs, "/board path" prints where the file is',
      argumentHint: '[check|sync|path]',
    })
    try {
      const path = await pathOf($)
      if ((await ensureBoard($, path)) === 'migrated') {
        $.ui.log(`session-board: this project's board starts from an earlier board: ${path}`)
      }
    } catch (error) {
      $.ui.log(`session-board: could not prepare the board file: ${error instanceof Error ? error.message : String(error)}`)
    }
    await refresh($, true)
    $.clock.every(POLL_MS, () => void refresh($).then(() => look($)).catch(() => undefined))
    void $.ui.open({ id: PANE, title: TITLE })

    return next(e)
  })

  // Every ask the person types lands on the board as one distilled line, so it
  // can be picked up later even when it arrives in the middle of other work.
  on('prompt.submit', async ($, e, next) => {
    // Only asks typed while a turn runs: one sent to an idle session is answered at once.
    if (e.turnId && !e.command && !e.isMeta && worthCapturing(e.text)) {
      void pathOf($)
        .then(path => capture($, e.text, path))
        .catch(() => undefined)
    }
    return next(e)
  })

  // Work that usually changes the board marks it dirty, with a short reason.
  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    if (result.deny !== undefined) return result
    const why =
      e.tool === 'Bash'
        ? bashReason(e.command, e.run_in_background === true)
        : e.tool === 'Agent'
          ? `agent started: ${e.description}`
          : undefined
    if (why !== undefined) await markDirty($, why).catch(() => undefined)

    return result
  }).catch(($, e, next) => next(e))

  // A subagent's run ended: dirty. The main turn ended: remind if still dirty.
  on('turn.complete', async ($, e, next) => {
    try {
      if (e.agentId !== undefined) {
        const agent = (await $.agent.list()).find(a => a.id === e.agentId)
        await markDirty($, `agent finished: ${agent?.description || e.agentId}`)
      } else await remind($)
    } catch {
      // A missed reminder is not worth failing the turn's end for.
    }

    return next(e)
  })

  on('command.run', { command: 'board' }, async ($, e) => {
    const word = e.args.trim()
    if (word === 'path') return { text: await pathOf($) }
    if (word === 'check' || word === 'sync') {
      try {
        return { text: await (word === 'check' ? runCheck($) : sync($)) }
      } catch (error) {
        return { text: `${word === 'check' ? 'Check' : 'Sync'} failed: ${error instanceof Error ? error.message : String(error)}` }
      }
    }
    await refresh($, true)
    await $.ui.open({ id: PANE, title: TITLE })

    return { text: 'Session board opened.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const { updated, problem, ...all } = await read($, board)
    const { agents, now } = await read($, live)
    const sections = arrange(withLiveAgents(all.sections, agents))
    const at = stampMs(updated)
    const orphans = orphanRuns(all.sections, agents)

    return (
      <Box flexDirection="column" width={e.props.bodyColumns}>
        <Text bold>{TITLE}</Text>
        {updated !== '' && (
          <Text color={at !== undefined && now - at > STALE_MS ? 'warning' : 'subtle'} wrap="wrap">
            {`Updated ${updated}${at !== undefined && now > 0 ? ` · ${ageText(now - at)}` : ''}${orphans > 0 ? ` · ${String(orphans)} run lines with no live agent` : ''}`}
          </Text>
        )}
        {sections.length > 0 && (
          <Box flexDirection="row" gap={2} flexWrap="wrap">
            {SUMMARY.filter(state => countOf(sections, state) > 0).map(state => (
              <Text color={MARKS[state].color} bold={state === 'you'}>
                {`${MARKS[state].glyph} ${String(countOf(sections, state))} ${SUMMARY_WORDS[state]}`}
              </Text>
            ))}
          </Box>
        )}
        {problem !== undefined && (
          <Text color="error" wrap="wrap">
            {problem}
          </Text>
        )}
        {sections.length === 0 && problem === undefined && (
          <Text dimColor>Nothing on the board yet.</Text>
        )}
        {sections.map(section => (
          <Box flexDirection="column" marginTop={1}>
            <Box flexDirection="row" gap={1}>
              <Text bold color="claude">
                {section.title}
              </Text>
              <Text dimColor>{String(section.items.length)}</Text>
            </Box>
            {visibleItems(section.items).map(item => (
              <Box flexDirection="row">
                <Box width={2} flexShrink={0}>
                  <Text color={MARKS[item.state].color}>
                    {MARKS[item.state].glyph}
                  </Text>
                </Box>
                <Box flexDirection="column" flexGrow={1} flexShrink={1}>
                  <Text wrap="wrap" dimColor={item.state === 'done'}>
                    {item.text}
                  </Text>
                  {item.note !== undefined && (
                    <Text dimColor wrap="wrap">
                      {item.note}
                    </Text>
                  )}
                </Box>
              </Box>
            ))}
            {hiddenDone(section.items) > 0 && (
              <Text dimColor>{`✓ ${String(hiddenDone(section.items))} earlier done`}</Text>
            )}
          </Box>
        ))}
        <Box marginTop={1}>
          <Text dimColor wrap="wrap">
            ▶ running ● needs you ○ to do ◇ dated ~ watching ✓ done
          </Text>
        </Box>
      </Box>
    )
  })
}
