import type { HandoffStatus, LiveAgent } from '../types'

const TASK_CHARS = 4000
const REPORT_CHARS = 6000
const GIT_LINES = 40
const NO_TASK = 'Not recorded.'

/** What one handoff file is written from. */
export type Handoff = {
  id: string
  name: string
  type: string
  model: string
  status: HandoffStatus
  session: string
  saved: string
  cwd: string
  isShared: boolean
  branch: string
  commits: string
  changes: string
  task: string
  report: string
}

function oneLine(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
}

function capped(text: string, count: number): string {
  const lines = text.split('\n').filter(one => one.trim() !== '')

  return lines.length <= count
    ? lines.join('\n')
    : [...lines.slice(0, count), `... ${String(lines.length - count)} more`].join('\n')
}

/** The file's text. The first lines are read back by `readHead`. */
export function handoffText(h: Handoff): string {
  const block = (title: string, body: string, empty: string) => [`## ${title}`, '', body.trim() === '' ? empty : body.trim(), '']
  const shared = h.isShared ? ' (shared checkout: may include work that is not this agent\'s)' : ''
  // The head keeps the task, the tail the report: that is where each says most.
  const task = h.task.length > TASK_CHARS ? `${h.task.slice(0, TASK_CHARS)}\n[cut]` : h.task
  const report = h.report.length > REPORT_CHARS ? `[cut]\n${h.report.slice(-REPORT_CHARS)}` : h.report

  return [
    `# Handoff: ${oneLine(h.name)}`,
    `status: ${h.status}`,
    `saved: ${h.saved}`,
    `agent: ${h.id} (${h.type}, ${h.model === '' ? 'model unknown' : h.model})`,
    `session: ${h.session}`,
    `folder: ${h.cwd}`,
    `branch: ${h.branch === '' ? 'not a git folder' : h.branch}`,
    '',
    'Written by session-board. The task and the report are the agent\'s record, not the person\'s approval of anything. Check the folder before continuing.',
    '',
    ...block('Task', task, NO_TASK),
    ...block(h.status === 'completed' ? 'Report' : 'Last words', report, 'Nothing written yet.'),
    ...block(`Commits since it started${shared}`, capped(h.commits, GIT_LINES), 'None.'),
    ...block(`Uncommitted files${shared}`, capped(h.changes, GIT_LINES), 'None.'),
  ].join('\n')
}

/** Name, status and time of a handoff file, or undefined for any other text. */
export function readHead(text: string): { name: string; status: string; saved: string } | undefined {
  const m = /^# Handoff: (.*)\nstatus: (.*)\nsaved: (.*)\n/.exec(text)

  return m === null ? undefined : { name: m[1] ?? '', status: m[2] ?? '', saved: m[3] ?? '' }
}

/** The task a handoff file holds, or '' when it has none. */
export function readTask(text: string): string {
  const task = /\n## Task\n\n([\s\S]*?)\n\n## (?:Report|Last words)\n/.exec(text)?.[1] ?? ''

  return task === NO_TASK ? '' : task
}

/** The same file with another status; the rest stays as it was written. */
export function withStatus(text: string, status: HandoffStatus): string {
  return text.replace(/^(# Handoff: .*\nstatus: ).*/, `$1${status}`)
}

/** `claude-opus-5-6[1m]` reads as `Opus 5.6`; a name of another shape stays. */
export function modelName(id: string | undefined): string {
  if (id === undefined) return ''
  const m = /claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(id)
  if (m === null) return oneLine(id)
  const family = m[1] ?? ''

  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${m[2] ?? ''}${m[3] === undefined ? '' : `.${m[3]}`}`
}

/** `fix checkout · Sonnet 5.6 · 6 min · 84k tokens`, leaving out what is unknown. */
export function agentLine(agent: LiveAgent): string {
  const { minutes, kiloTokens } = agent
  const time = minutes < 1 ? 'just started' : minutes < 60 ? `${String(minutes)} min` : `${String(Math.floor(minutes / 60))} h ${String(minutes % 60)} min`

  return [agent.name, agent.model, agent.isWaiting ? `waiting, ${time}` : time, kiloTokens > 0 ? `${String(kiloTokens)}k tokens` : '']
    .filter(one => one !== '')
    .join(' · ')
}

/** A prompt without the system text the engine may put around it. */
export function taskOf(text: string): string {
  return text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim()
}

/** The text of a message's content, as the Messages API spells it. */
export function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''

  return content
    .map(block => (typeof block === 'object' && block !== null && 'text' in block && typeof block.text === 'string' ? block.text : ''))
    .filter(text => text !== '')
    .join('\n')
}
