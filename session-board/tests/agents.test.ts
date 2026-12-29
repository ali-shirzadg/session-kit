import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { AgentInfo } from 'claude-code'

import { KEPT, LOST_MS, SNAPSHOT_MS } from '../hooks/agents'
import { agentLine, handoffText, modelName, readHead, readTask } from '../hooks/handoff'

type Engine = Parameters<TestBody>[0]
type On = Parameters<TestBody>[1]

const DIR = '/home/someone/.claude/plugins/data/session-board-session-kit/handoffs/farm-38415b81321d'
const POLL = 3000
const START = { cwd: '/work/farm', surface: 'terminal', isInteractive: true } as const

const WORKER: AgentInfo = {
  id: 'a1',
  description: 'fix checkout',
  type: 'general-purpose',
  status: 'running',
  kind: 'local_agent',
  taskStatus: 'running',
  label: 'fix checkout',
  startTime: 0,
  cwd: '/work/farm-wt',
  model: 'claude-sonnet-5-6',
  tokenCount: 84_200,
  tokenSamples: [84_200],
  hasRow: true,
}

const PANE = {
  title: 'Session board',
  isFocused: false,
  bodyColumns: 60,
  placement: 'dock',
  scroll: { offset: 0, bodyRows: 30 },
  view: {},
} as const

// Files live in memory; git answers for the agent's own worktree.
function world(on: On) {
  const clock = mock.clock(on)
  const files = new Map<string, { text: string; mtimeMs: number }>()
  const seen = { agents: [] as AgentInfo[], files, clock, now: 0, report: 'Working on it.', logs: [] as string[] }
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? '/home/someone' : undefined }))
  on('session.root', () => ({ value: '/work/farm' }))
  on('session.repo', () => ({ value: null }))
  on('session.id', () => ({ value: 's1' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.messages', () => ({
    value: [
      // As the engine answers it: system text only, the task is not in it.
      { role: 'user', content: `<system-reminder>\n${'x'.repeat(9000)}\n</system-reminder>` },
      { role: 'assistant', content: [{ type: 'text', text: seen.report }] },
    ] as never,
  }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('agent.list', () => ({ value: seen.agents }))
  on('agent.report', (_, e) => ({ text: e.text, review: 'cleared' as const }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.log', (_, e) => {
    seen.logs.push(e.text)

    return { value: undefined }
  })
  on('process.run', (_, e) => {
    const line = e.argv.join(' ')
    const stdout = line.includes('--abbrev-ref')
      ? 'fix/rounding\n'
      : line.includes('--short HEAD')
        ? 'abc1234\n'
        : line.includes(' log ')
          ? 'abc1234 round once\n'
          : ' M src/total.ts\n'

    return { value: { exitCode: 0, stdout, stderr: '' } as never }
  })
  on('fs.exists', (_, e) => ({ value: files.has(e.path) || [...files.keys()].some(one => one.startsWith(`${e.path}/`)) }))
  on('fs.read', (_, e) => ({ value: files.get(e.path)?.text ?? '{"sections":[]}' }))
  on('fs.stat', (_, e) => ({ value: { mtimeMs: files.get(e.path)?.mtimeMs ?? 0 } as never }))
  on('fs.write', (_, e) => {
    files.set(e.path, { text: String(e.text), mtimeMs: seen.now })

    return { value: undefined }
  })
  on('fs.remove', (_, e) => {
    files.delete(e.path)

    return { value: undefined }
  })
  on('fs.list', (_, e) => ({
    value: [...files]
      .filter(([path]) => path.startsWith(`${String(e.path)}/`))
      .map(([path, file]) => ({ name: path.split('/').at(-1) ?? '', mtimeMs: file.mtimeMs })) as never,
  }))

  return seen
}

async function pass(seen: ReturnType<typeof world>, ms: number) {
  seen.now += ms
  await seen.clock.advance(ms)
}

async function drawn($: Engine): Promise<string> {
  const ui = await $.ui.mount({ plugin: 'session-board', surface: 'terminal', component: 'Pane', requestId: 'session-board', props: PANE })
  const text = JSON.stringify(await ui.findAll({ type: 'Text' }))
  await ui.unmount()

  return text
}

const report = (status: 'completed' | 'failed' | 'stopped', text: string) => ({
  agentId: 'a1',
  subagentType: 'general-purpose',
  provider: { plugin: 'engine', tier: 'core' } as const,
  status,
  text,
})

test('an agent at work is drawn from the engine and leaves when it ends', async ($, on) => {
  const seen = world(on)
  await $.session.start(START)
  seen.agents = [WORKER]
  await pass(seen, POLL)
  expect(await drawn($)).toContain('fix checkout · Sonnet 5.6 · just started · 84k tokens')
  // The board file holds none of it.
  const boards = [...seen.files].filter(([path]) => path.includes('/boards/'))
  expect(boards.some(([, file]) => file.text.includes('fix checkout'))).toBe(false)
  await $.agent.report(report('completed', 'Done: rounded once.'))
  seen.agents = []
  await pass(seen, POLL)
  expect(await drawn($)).not.toContain('fix checkout')
})

test('a snapshot while it runs, and a late one does not replace the report', async ($, on) => {
  const seen = world(on)
  await $.session.start(START)
  seen.agents = [WORKER]
  await $.turn.start({ text: 'Fix the rounding in checkout.', turnId: 't1', agentId: 'a1' })
  await pass(seen, POLL)
  const file = () => seen.files.get(`${DIR}/a1.md`)?.text ?? ''
  expect(readHead(file())?.status).toBe('running')
  expect(file()).toContain('Fix the rounding in checkout.')
  expect(file()).toContain('branch: fix/rounding at abc1234')
  expect(file()).toContain('M src/total.ts')

  await $.agent.report(report('completed', 'Done: rounded once.'))
  // The engine still lists it as running for a while.
  await pass(seen, SNAPSHOT_MS * 2)
  expect(readHead(file())?.status).toBe('completed')
  seen.agents = []
  await pass(seen, POLL)
  expect(file()).toContain('Done: rounded once.')

  // Woken again, it is followed again, under its first task.
  seen.agents = [WORKER]
  await $.turn.start({ text: 'One more thing.', turnId: 't2', agentId: 'a1' })
  await pass(seen, POLL)
  expect(readHead(file())?.status).toBe('running')
  expect(readTask(file())).toBe('Fix the rounding in checkout.')
})

test('a stopped agent tells the main conversation where its handoff is', async ($, on) => {
  const seen = world(on)
  await $.session.start(START)
  seen.agents = [WORKER]
  await pass(seen, POLL)
  const stopped = await $.agent.report(report('stopped', ''))
  expect(stopped.text).toContain(`${DIR}/a1.md`)
  expect(seen.files.get(`${DIR}/a1.md`)?.text).toContain('Working on it.')
  seen.agents = []
  await pass(seen, POLL)
  expect(await drawn($)).toContain('fix checkout · stopped')

  const done = await $.agent.report(report('completed', 'All good.'))
  expect(done.text).toBe('All good.')
})

test('an agent gone without a report still leaves its handoff', async ($, on) => {
  const seen = world(on)
  await $.session.start(START)
  seen.agents = [WORKER]
  await pass(seen, POLL)
  seen.agents = [{ ...WORKER, status: 'killed' }]
  await pass(seen, POLL)
  expect(readHead(seen.files.get(`${DIR}/a1.md`)?.text ?? '')?.status).toBe('stopped')
})

test('a handoff whose session closed is shown as interrupted, a fresh one of another session is not', async ($, on) => {
  const seen = world(on)
  const left = (id: string) =>
    handoffText({ id, name: `task ${id}`, type: 'x', model: '', status: 'running', session: 's0', saved: '2026-12-29 07:00', cwd: '/w', isShared: false, branch: '', commits: '', changes: '', task: 't', report: '' })
  seen.now = LOST_MS
  await seen.clock.advance(LOST_MS)
  seen.files.set(`${DIR}/old.md`, { text: left('old'), mtimeMs: 0 })
  seen.files.set(`${DIR}/other.md`, { text: left('other'), mtimeMs: LOST_MS })
  await $.session.start(START)
  await pass(seen, POLL)
  expect(readHead(seen.files.get(`${DIR}/old.md`)?.text ?? '')?.status).toBe('interrupted')
  expect(readHead(seen.files.get(`${DIR}/other.md`)?.text ?? '')?.status).toBe('running')
  expect(await drawn($)).toContain('task old · interrupted')
})

test('only the newest handoffs are kept', async ($, on) => {
  const seen = world(on)
  for (let i = 0; i < KEPT + 5; i += 1)
    seen.files.set(`${DIR}/h${String(i)}.md`, { text: `# Handoff: n\nstatus: completed\nsaved: x\n`, mtimeMs: i })
  await $.session.start(START)
  await pass(seen, POLL)
  const left = [...seen.files.keys()].filter(path => path.startsWith(DIR))
  expect(left).toHaveLength(KEPT)
  expect(left).not.toContain(`${DIR}/h0.md`)
})

test('names and lines read plainly', () => {
  expect(modelName('claude-opus-5-6[1m]')).toBe('Opus 5.6')
  expect(modelName('claude-haiku-5-5-20261001')).toBe('Haiku 5.5')
  expect(modelName('claude-opus-5')).toBe('Opus 5')
  expect(modelName('other-model')).toBe('other-model')
  expect(agentLine({ id: 'a', name: 'x', model: '', minutes: 75, kiloTokens: 0, isWaiting: true })).toBe('x · waiting, 1 h 15 min')
})
