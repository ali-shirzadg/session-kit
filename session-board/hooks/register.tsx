import { atom, read, update } from 'claude-code'
import type { Color, EngineInterface, Register } from 'claude-code'

import type { BoardItemState } from '../types'
import { EMPTY, applyCheck, arrange, countOf, hiddenDone, parseBoard, parseCheck, visibleItems } from './board'
import { NO_AGENTS, handoffs, onAgentTurn, onReport, pollAgents } from './agents'
import { agentLine } from './handoff'
import { capture, worthCapturing } from './inbox'
import { boardPath, ensureBoard, localStamp, sharedPath } from './paths'

const PANE = 'session-board'
const TITLE = 'Session board'
const POLL_MS = 3000
const CHECK_MS = 120_000
const board = atom({ plugin: 'session-board', key: 'board' } as const, EMPTY)
// The same value agents.ts writes; each file has to name the state it reads.
const agentsView = atom({ plugin: 'session-board', key: 'agents' } as const, NO_AGENTS)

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
// The project's board file, and the session root it was resolved for: `/cd` or a
// move to another project changes the root, and with it the board.
let boardFile: { root: string; path: string } | undefined

async function pathOf($: EngineInterface): Promise<string> {
  const root = await $.session.root()
  if (boardFile?.root !== root) {
    const path = await boardPath($)
    await ensureBoard($, path)
    if (boardFile?.path !== path) seenMtimeMs = -1
    boardFile = { root, path }
  }

  return boardFile.path
}

/**
 * Copies the board all projects shared before 0.2.0 into this project's board,
 * only while that one is still empty. The shared file is left as it is.
 */
async function importShared($: EngineInterface): Promise<string> {
  const path = await pathOf($)
  const shared = await sharedPath($)
  if (!(await $.fs.exists(shared))) return `Nothing to import: there is no shared board at ${shared}.`
  if (parseBoard(await $.fs.read(path)).sections.some(section => section.items.length > 0)) {
    return `Not imported: this project's board already has lines (${path}).`
  }
  const text = await $.fs.read(shared)
  parseBoard(text)
  await $.fs.write(path, text)
  await refresh($, true)

  return `Imported the old shared board into this project's board: ${path}. The old file was left at ${shared}.`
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

// Said once for each reason: the poll comes back every few seconds.
let agentProblem: string | undefined
function noteAgentProblem($: EngineInterface, error: unknown): void {
  const reason = error instanceof Error ? error.message : String(error)
  // Before a headless session is built there is no agent list yet: the next poll has it.
  if (reason === agentProblem || reason.includes('not available in this mode')) return
  agentProblem = reason
  $.ui.log(`session-board: agents not updated: ${reason}`)
}

/** `/board handoffs`: the newest ones, with where each file is. */
async function listHandoffs($: EngineInterface): Promise<string> {
  const all = await handoffs($)
  if (all.length === 0) return 'No handoffs saved for this project yet.'

  return all
    .slice(0, 10)
    .map(one => `${one.saved}  ${one.status}: ${one.name}\n  ${one.path}`)
    .join('\n')
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'board',
      description: 'Show the session board; "/board check" refreshes the monitor lines, "/board path" prints where this project\'s file is, "/board handoffs" lists what stopped agents left, "/board import" copies in the old shared board',
      argumentHint: '[check|path|handoffs|import]',
    })
    try {
      // Also when the file was deleted since the path was resolved.
      await ensureBoard($, await pathOf($))
    } catch (error) {
      $.ui.log(`session-board: could not prepare the board file: ${error instanceof Error ? error.message : String(error)}`)
    }
    await refresh($, true)
    $.clock.every(POLL_MS, () => {
      void refresh($)
      void pollAgents($).catch(error => noteAgentProblem($, error))
    })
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

  on('turn.start', ($, e, next) => {
    if (e.agentId !== undefined) onAgentTurn(e.agentId, e.text)

    return next(e)
  })

  // A subagent's run ended. Its handoff is saved before the report goes on, and
  // one that did not finish tells the main conversation where the file is.
  on('agent.report', async ($, e, next) => {
    const path = await onReport($, e.agentId, e.status, e.text).catch(error => {
      noteAgentProblem($, error)

      return undefined
    })
    const result = await next(e)
    if (path === undefined || e.status === 'completed' || result.consumed !== undefined) return result

    return { ...result, text: `${result.text}\n\n[session-board] This agent did not finish. Its handoff (task, last words, branch, commits, uncommitted files): ${path}`.trim() }
  })

  on('command.run', { command: 'board' }, async ($, e) => {
    if (e.args.trim() === 'path') return { text: await pathOf($) }
    if (e.args.trim() === 'import') {
      try {
        return { text: await importShared($) }
      } catch (error) {
        return { text: `Import failed: ${error instanceof Error ? error.message : String(error)}` }
      }
    }
    if (e.args.trim() === 'handoffs') {
      try {
        return { text: await listHandoffs($) }
      } catch (error) {
        return { text: `Could not list the handoffs: ${error instanceof Error ? error.message : String(error)}` }
      }
    }
    if (e.args.trim() === 'check') {
      try {
        return { text: await runCheck($) }
      } catch (error) {
        return { text: `Check failed: ${error instanceof Error ? error.message : String(error)}` }
      }
    }
    // A word it does not know must not look as if it had worked.
    if (e.args.trim() !== '') {
      return { text: `Unknown: /board ${e.args.trim()}. Nothing was done. Use /board, /board check, /board path, /board handoffs or /board import.` }
    }
    await refresh($, true)
    await $.ui.open({ id: PANE, title: TITLE })

    return { text: 'Session board opened.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const { updated, problem, ...all } = await read($, board)
    const sections = arrange(all.sections)
    const agents = await read($, agentsView)

    return (
      <Box flexDirection="column" width={e.props.bodyColumns}>
        <Text bold>{TITLE}</Text>
        {updated !== '' && <Text dimColor>Updated {updated}</Text>}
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
        {agents.live.length + agents.ended.length > 0 && (
          <Box flexDirection="column" marginTop={1}>
            <Box flexDirection="row" gap={1}>
              <Text bold color="claude">
                Agents
              </Text>
              <Text dimColor>{String(agents.live.length)}</Text>
            </Box>
            {agents.live.map(agent => (
              <Box flexDirection="row">
                <Box width={2} flexShrink={0}>
                  <Text color={MARKS.run.color}>{MARKS.run.glyph}</Text>
                </Box>
                <Text wrap="wrap">{agentLine(agent)}</Text>
              </Box>
            ))}
            {agents.ended.map(agent => (
              <Box flexDirection="row">
                <Box width={2} flexShrink={0}>
                  <Text color={MARKS.you.color}>{MARKS.you.glyph}</Text>
                </Box>
                <Text wrap="wrap">{`${agent.name} · ${agent.status} · /board handoffs`}</Text>
              </Box>
            ))}
          </Box>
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
