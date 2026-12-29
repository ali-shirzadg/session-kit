import { atom, read, update } from 'claude-code'
import type { AgentInfo, EngineInterface } from 'claude-code'

import type { AgentsView, HandoffStatus, LiveAgent } from '../types'
import { handoffText, modelName, readHead, readTask, taskOf, textOf, withStatus } from './handoff'
import { handoffDir, localStamp } from './paths'

/** A running agent's handoff is written again this often, so a closed session loses little. */
export const SNAPSHOT_MS = 2 * 60_000
/** A handoff still marked running and not written for this long lost its session. */
export const LOST_MS = 3 * SNAPSHOT_MS
/** How long an agent that did not finish stays on the pane. */
export const ENDED_SHOWN_MS = 30 * 60_000
/** Handoffs kept for each project; the oldest go first. */
export const KEPT = 50

const GIT_MS = 5000

export const NO_AGENTS: AgentsView = { live: [], ended: [] }
const agentsView = atom({ plugin: 'session-board', key: 'agents' } as const, NO_AGENTS)

// The module's own: a reload starts them over, and the next poll fills them.
const known = new Map<string, AgentInfo>()
const snapshotAt = new Map<string, number>()
// An agent that reported can be listed as running a moment longer: 'reported'
// until it is seen gone, so a late snapshot does not replace its handoff. Seen
// at work after 'gone', it was woken again.
const over = new Map<string, 'reported' | 'gone'>()
// The prompt each agent began with: its own messages, read from outside, do not
// hold it.
const tasks = new Map<string, string>()
let isPolling = false
let sweptAt = Number.NEGATIVE_INFINITY

function isAtWork(agent: AgentInfo): boolean {
  return agent.status === 'running' || agent.status === 'pending' || agent.status === 'waiting'
}

function nameOf(agent: AgentInfo): string {
  return (agent.description || agent.name || agent.id).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
}

async function git($: EngineInterface, cwd: string, ...args: string[]): Promise<string> {
  try {
    const run = await $.process.run(['git', '-C', cwd, ...args], { timeoutMs: GIT_MS })

    return run.exitCode === 0 ? run.stdout.trimEnd() : ''
  } catch {
    return ''
  }
}

/** A subagent's run begins. The first prompt is its task; later ones are messages to it. */
export function onAgentTurn(id: string, prompt: string): void {
  const task = taskOf(prompt)
  if (task !== '' && !tasks.has(id)) tasks.set(id, task)
}

/** Writes one agent's handoff and answers its path. `report` absent: its last words are read. */
async function save($: EngineInterface, agent: AgentInfo, status: HandoffStatus, report?: string): Promise<string> {
  const messages: unknown = await $.session.messages({ agentId: agent.id, as: 'api' }).catch(() => [])
  const said = (Array.isArray(messages) ? messages : []).map((one: { role?: unknown; content?: unknown }) => ({
    role: one.role,
    text: textOf(one.content),
  }))
  const [branch, head, commits, changes, root, session, dir] = await Promise.all([
    git($, agent.cwd, 'rev-parse', '--abbrev-ref', 'HEAD'),
    git($, agent.cwd, 'rev-parse', '--short', 'HEAD'),
    git($, agent.cwd, 'log', '--oneline', `--since=${new Date(agent.startTime).toISOString()}`),
    git($, agent.cwd, 'status', '--short'),
    $.session.root(),
    $.session.id(),
    handoffDir($),
  ])
  const path = `${dir}/${agent.id.replace(/[^A-Za-z0-9._-]+/g, '-')}.md`
  // After a reload the prompt is gone; the file written before still has it.
  const task = tasks.get(agent.id) ?? readTask(await $.fs.read(path).catch(() => ''))
  const text = handoffText({
    id: agent.id,
    name: nameOf(agent),
    type: agent.type,
    model: modelName(agent.model),
    status,
    session,
    saved: localStamp(new Date(await $.clock.now())),
    cwd: agent.cwd,
    isShared: agent.cwd === root,
    branch: branch === '' ? '' : `${branch} at ${head}`,
    commits,
    changes,
    task,
    report: report !== undefined && report.trim() !== '' ? report : (said.findLast(one => one.role === 'assistant' && one.text !== '')?.text ?? ''),
  })
  // It reported while this snapshot was being read: the finished one stands.
  if (status === 'running' && over.has(agent.id)) return path
  await $.fs.write(path, text)

  return path
}

async function showEnded($: EngineInterface, id: string, name: string, status: HandoffStatus): Promise<void> {
  const at = await $.clock.now()
  await update($, agentsView, view => ({ ...view, ended: [...view.ended.filter(one => one.id !== id), { id, name, status, at }] }))
}

/**
 * An agent's run ended, was stopped or failed: saves its handoff and answers
 * the file's path; undefined when the engine no longer lists the agent.
 */
export async function onReport($: EngineInterface, id: string, status: HandoffStatus, text: string): Promise<string | undefined> {
  over.set(id, 'reported')
  const agent = (await $.agent.list()).find(one => one.id === id) ?? known.get(id)
  if (agent === undefined) return undefined
  const path = await save($, agent, status, text)
  if (status !== 'completed') await showEnded($, id, nameOf(agent), status)

  return path
}

type Entry = { path: string; name: string; status: string; saved: string; mtimeMs: number; text: string }

/** This project's handoffs, newest first. */
export async function handoffs($: EngineInterface): Promise<Entry[]> {
  const dir = await handoffDir($)
  if (!(await $.fs.exists(dir))) return []
  const files = (await $.fs.list(dir)).filter(one => one.name.endsWith('.md'))
  const found = await Promise.all(
    files.map(async file => {
      const path = `${dir}/${file.name}`
      const text = await $.fs.read(path).catch(() => '')
      const head = readHead(text)

      return head === undefined ? undefined : { path, ...head, mtimeMs: file.mtimeMs, text }
    }),
  )

  return found.filter(one => one !== undefined).sort((a, b) => b.mtimeMs - a.mtimeMs)
}

/** Marks handoffs whose session closed under the agent, shows them once, and drops the oldest files. */
async function sweep($: EngineInterface, now: number): Promise<void> {
  const all = await handoffs($)
  for (const one of all) {
    const id = (one.path.split('/').at(-1) ?? '').replace(/\.md$/, '')
    if (one.status !== 'running' || now - one.mtimeMs < LOST_MS || known.has(id)) continue
    await $.fs.write(one.path, withStatus(one.text, 'interrupted'))
    await showEnded($, id, one.name, 'interrupted')
  }
  for (const one of all.slice(KEPT)) if (one.status !== 'running') await $.fs.remove(one.path)
}

/** One look at the agent list: redraws what changed and saves what is due. */
export async function pollAgents($: EngineInterface): Promise<void> {
  if (isPolling) return
  isPolling = true
  try {
    const now = await $.clock.now()
    const listed = await $.agent.list()
    const working = listed.filter(isAtWork)
    const atWork = new Set(working.map(one => one.id))
    for (const [id, state] of over) if (state === 'reported' && !atWork.has(id)) over.set(id, 'gone')
    for (const id of atWork) if (over.get(id) === 'gone') over.delete(id)
    const running = working.filter(one => !over.has(one.id))

    const live: LiveAgent[] = running.map(one => ({
      id: one.id,
      name: nameOf(one),
      model: modelName(one.model),
      minutes: Math.max(0, Math.floor((now - one.startTime) / 60_000)),
      kiloTokens: Math.round(one.tokenCount / 1000),
      isWaiting: one.status === 'waiting',
    }))
    const view = await read($, agentsView)
    const ended = view.ended.filter(one => now - one.at < ENDED_SHOWN_MS && !atWork.has(one.id))
    if (JSON.stringify(live) !== JSON.stringify(view.live) || ended.length !== view.ended.length)
      await update($, agentsView, () => ({ live, ended }))

    // Gone without a report (a teammate, or one the engine dropped).
    for (const [id, last] of known) {
      if (atWork.has(id)) continue
      known.delete(id)
      snapshotAt.delete(id)
      if (over.has(id)) continue
      over.set(id, 'gone')
      const status = listed.find(one => one.id === id)?.status
      const end: HandoffStatus = status === 'completed' || status === 'idle' ? 'completed' : status === 'failed' ? 'failed' : 'stopped'
      await save($, last, end)
      if (end !== 'completed') await showEnded($, id, nameOf(last), end)
    }
    for (const one of running) {
      known.set(one.id, one)
      if (now - (snapshotAt.get(one.id) ?? Number.NEGATIVE_INFINITY) < SNAPSHOT_MS) continue
      snapshotAt.set(one.id, now)
      await save($, one, 'running')
    }
    if (now - sweptAt >= SNAPSHOT_MS) {
      sweptAt = now
      await sweep($, now)
    }
  } finally {
    isPolling = false
  }
}
