import { expect, mock, test } from 'claude-code/testing'

import type { TestBody } from 'claude-code/testing'

import { parseBoard, parseRef } from '../hooks/board'
import { ageText, applySync, bashReason, mentioning, orphanRuns, reminder, stampMs, withLiveAgents } from '../hooks/stale'

type On = Parameters<TestBody>[1]

const RAN = { stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
const PANE = {
  title: 'Session board',
  isFocused: false,
  bodyColumns: 60,
  placement: 'dock',
  scroll: { offset: 0, bodyRows: 30 },
  view: {},
} as const
const NOW = new Date(2026, 11, 5, 10, 30).getTime()

test('a ref reads from its short spelling or its object, and nothing else', () => {
  expect(parseRef('pr:acme/tool#12')).toEqual({ kind: 'pr', repo: 'acme/tool', number: 12 })
  expect(parseRef('agent:a1b2')).toEqual({ kind: 'agent', id: 'a1b2' })
  expect(parseRef({ kind: 'pr', repo: 'acme/tool', number: '7' })).toEqual({ kind: 'pr', repo: 'acme/tool', number: 7 })
  expect(parseRef('pr:nope')).toBe(undefined)
  expect(parseRef({ kind: 'agent' })).toBe(undefined)
})

test('the board age and the reasons read as short lines', () => {
  expect(stampMs('2026-12-05 10:05')).toBe(new Date(2026, 11, 5, 10, 5).getTime())
  expect(stampMs('')).toBe(undefined)
  expect(ageText(30_000)).toBe('just now')
  expect(ageText(25 * 60_000)).toBe('25 min ago')
  expect(ageText(125 * 60_000)).toBe('2 h 5 min ago')
  expect(bashReason('gh pr merge 228 --squash', false)).toBe('gh pr merge #228')
  expect(bashReason('git push -u origin feat/x', false)).toBe('git push')
  expect(bashReason('npm test', true)).toBe('background command: npm test')
  expect(bashReason('ls', false)).toBe(undefined)
})

test('the reminder counts the open lines that name the pull request', () => {
  const { sections } = parseBoard(
    JSON.stringify({
      sections: [
        { title: 'Release', items: [{ text: 'Review #228', state: 'you' }, { text: 'Ship it', ref: 'pr:acme/tool#228' }, { text: '#2280 is other' }] },
        { title: 'Done', items: [{ text: '#228 opened', state: 'done' }] },
      ],
    }),
  )
  expect(mentioning(sections, [228])).toBe(2)
  expect(reminder(['gh pr merge #228'], sections)).toMatch(/^Board may be stale: gh pr merge #228; 2 board items mention #228\./)
})

test('agents at work show as run lines, and run lines whose agent stopped are counted', () => {
  const { sections } = parseBoard(
    JSON.stringify({
      sections: [{ title: 'Running now', kind: 'running', items: [{ state: 'run', text: 'Old agent', ref: 'agent:gone' }] }],
    }),
  )
  const live = [{ id: 'a1', label: 'Fix the parser' }]
  expect(orphanRuns(sections, live)).toBe(1)
  expect(withLiveAgents(sections, live)[0]?.items.map(i => [i.text, i.auto])).toEqual([
    ['Old agent', undefined],
    ['Fix the parser', true],
  ])
})

test('sync moves a merged line to Done and flags a closed one', () => {
  const text = JSON.stringify({
    updated: 'before',
    sections: [
      { title: 'Release', items: [{ state: 'run', text: 'PR 1', ref: 'pr:acme/tool#1' }, { state: 'todo', text: 'PR 2', ref: { kind: 'pr', repo: 'acme/tool', number: 2 } }] },
      { title: 'Done today', items: [] },
    ],
  })
  const outcomes = new Map([
    ['pr:acme/tool#1', { state: 'done' as const, note: 'merged' }],
    ['pr:acme/tool#2', { state: 'you' as const, note: 'closed without merging' }],
  ])
  const { text: after, changed } = applySync(text, outcomes, 'now')
  const board = parseBoard(after)
  expect(changed).toBe(2)
  expect(board.updated).toBe('now')
  expect(board.sections[0]?.items.map(i => [i.text, i.state])).toEqual([['PR 2', 'you']])
  expect(board.sections[1]?.items.map(i => [i.text, i.state, i.note])).toEqual([['PR 1', 'done', 'merged']])
  expect(applySync(after, outcomes, 'later').changed).toBe(0)
})

// A session whose board file the test holds; answers the file's text by reference.
async function session($: Parameters<TestBody>[0], on: On, updated: string) {
  const clock = mock.clock(on, { now: NOW })
  const rows = mock.session(on)
  const disk = {
    text: JSON.stringify({ updated, sections: [{ title: 'Release', items: [{ state: 'you', text: 'Merge #228' }] }] }),
    mtimeMs: 1,
  }
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? '/home/someone' : undefined }))
  on('session.cwd', () => ({ value: '/work/shop' }))
  on('process.run', () => ({ value: { ...RAN, exitCode: 0, stdout: '/work/shop\n' } }))
  on('fs.exists', () => ({ value: true }))
  on('fs.stat', () => ({ value: { kind: 'file' as const, size: disk.text.length, mtimeMs: disk.mtimeMs, isLink: false } }))
  on('fs.read', () => ({ value: disk.text }))
  on('agent.list', () => ({ value: [] }))
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await $.session.start({ cwd: '/work/shop', surface: 'terminal', isInteractive: true })

  return { clock, rows, disk }
}

const MAIN_DONE = { answer: 'ok', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' } as const

test('a merge with no board update since brings one reminder, at most every ten minutes', async ($, on) => {
  const { clock, rows } = await session($, on, '2026-12-05 10:00')
  await $.tool.call({ tool: 'Bash', command: 'gh pr merge 228 --squash' })
  await $.turn.complete(MAIN_DONE)
  const texts = () => rows.appended().map(r => JSON.stringify(r.message.content))
  expect(texts()).toHaveLength(1)
  expect(texts()[0]).toMatch(/Board may be stale: gh pr merge #228; 1 board items mention #228/)
  await $.turn.complete(MAIN_DONE)
  expect(texts()).toHaveLength(1)
  await clock.advance(10 * 60_000)
  await $.turn.complete(MAIN_DONE)
  expect(texts()).toHaveLength(2)
})

test('a board updated after the merge is left alone', async ($, on) => {
  const { clock, rows, disk } = await session($, on, '2026-12-05 10:00')
  await $.tool.call({ tool: 'Bash', command: 'git push origin main' })
  disk.text = disk.text.replace('10:00', '10:31')
  disk.mtimeMs = 2
  await clock.advance(3000)
  await $.turn.complete(MAIN_DONE)
  expect(rows.appended()).toHaveLength(0)
})

test('the pane shows how long ago the board was updated', async ($, on) => {
  const { clock } = await session($, on, '2026-12-05 10:00')
  await clock.advance(3000)
  const ui = await $.ui.mount({ plugin: 'session-board', surface: 'terminal', component: 'Pane', requestId: 'session-board', props: PANE })
  const line = await ui.find({ type: 'Text', text: /30 min ago/ })
  expect(line?.text).toBe('Updated 2026-12-05 10:00 · 30 min ago')
  await ui.unmount()
})
