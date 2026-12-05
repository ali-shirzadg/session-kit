import type { BoardItem, BoardSection, LiveAgent } from '../types'

/** Past this age the pane draws the board's age as a warning. */
export const STALE_MS = 20 * 60_000
/** At most one stale-board reminder in this long. */
export const REMIND_MS = 10 * 60_000

// Commands whose outcome usually changes a line on the board.
const SHIFTS = /\b(gh\s+pr\s+(?:merge|create)|git\s+push|gh\s+release|gh\s+run)\b/

/** The board's `updated` stamp (`YYYY-MM-DD HH:MM`, local time) as epoch ms. */
export function stampMs(updated: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(updated)
  if (!m) return undefined
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number]

  return new Date(y, mo - 1, d, h, mi).getTime()
}

/** "just now", "12 min ago", "3 h 5 min ago", "2 d ago". */
export function ageText(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000))
  if (min < 1) return 'just now'
  if (min < 60) return `${String(min)} min ago`
  if (min < 48 * 60) return `${String(Math.floor(min / 60))} h ${String(min % 60)} min ago`

  return `${String(Math.floor(min / 1440))} d ago`
}

/** Why a Bash command may have left the board behind, or undefined. */
export function bashReason(command: string, isBackground: boolean): string | undefined {
  const shift = SHIFTS.exec(command)
  if (shift) {
    const pr = /\bgh\s+pr\s+\w+\s+(\d+)/.exec(command)
    return `${(shift[1] ?? '').replace(/\s+/g, ' ')}${pr ? ` #${pr[1] ?? ''}` : ''}`
  }

  return isBackground ? `background command: ${command.trim().slice(0, 40)}` : undefined
}

/** The pull request numbers the reasons name (`#228`), once each. */
export function prNumbers(reasons: readonly string[]): number[] {
  const found = reasons.flatMap(one => [...one.matchAll(/#(\d+)/g)].map(m => Number(m[1])))
  return [...new Set(found)]
}

/** How many open lines name one of these pull requests, by text, note or ref. */
export function mentioning(sections: readonly BoardSection[], numbers: readonly number[]): number {
  if (numbers.length === 0) return 0
  const names = (one: BoardItem) =>
    numbers.some(
      n =>
        (one.ref?.kind === 'pr' && one.ref.number === n) ||
        new RegExp(`#${String(n)}\\b`).test(`${one.text} ${one.note ?? ''}`),
    )
  return sections.reduce((sum, s) => sum + s.items.filter(i => i.state !== 'done' && names(i)).length, 0)
}

/** The one line the main session gets when the board looks behind. */
export function reminder(reasons: readonly string[], sections: readonly BoardSection[]): string {
  const numbers = prNumbers(reasons)
  const shown = reasons.slice(-3).join('; ') + (reasons.length > 3 ? `; +${String(reasons.length - 3)} more` : '')
  const count = mentioning(sections, numbers)
  const tail =
    count > 0 ? `; ${String(count)} board items mention ${numbers.map(n => `#${String(n)}`).join(', ')}` : ''

  return `Board may be stale: ${shown}${tail}. Update the session board (states, refs, "updated") in this turn.`
}

/** `run` lines tied to an agent (`ref` kind agent) that is no longer at work. */
export function orphanRuns(sections: readonly BoardSection[], live: readonly LiveAgent[]): number {
  const ids = new Set(live.map(a => a.id))
  return sections.reduce(
    (sum, s) =>
      sum + s.items.filter(i => i.state === 'run' && i.ref?.kind === 'agent' && !ids.has(i.ref.id)).length,
    0,
  )
}

/**
 * The sections with every agent at work that no line refers to drawn as an
 * `auto` run line in the first `running` section. Nothing is stored.
 */
export function withLiveAgents(sections: readonly BoardSection[], live: readonly LiveAgent[]): BoardSection[] {
  const index = sections.findIndex(s => s.kind === 'running')
  if (index < 0 || live.length === 0) return [...sections]
  const known = new Set(
    sections.flatMap(s => s.items.flatMap(i => (i.ref?.kind === 'agent' ? [i.ref.id] : []))),
  )
  const extra: BoardItem[] = live
    .filter(a => !known.has(a.id))
    .map(a => ({ state: 'run', text: a.label, note: 'live agent, no board line', auto: true, ref: { kind: 'agent', id: a.id } }))

  return sections.map((s, i) => (i === index ? { ...s, items: [...s.items, ...extra] } : s))
}

/** What `/board sync` learned of one ref: finished well, or needs a look. */
export type Outcome = { state: 'done' | 'you'; note: string }

/**
 * Applies sync outcomes, keyed `pr:owner/repo#N` or `agent:<id>`, to the board
 * file's text. A line that is done moves to the first section whose title
 * starts with "Done"; one that needs a look stays put as a `you` line. Answers
 * the new text and how many lines changed.
 */
export function applySync(boardText: string, outcomes: ReadonlyMap<string, Outcome>, updated: string): { text: string; changed: number } {
  type Raw = Record<string, unknown> & { ref?: { kind?: string; repo?: string; number?: number; id?: string } | string }
  const board = JSON.parse(boardText) as Record<string, unknown> & { sections: { title: string; items: Raw[] }[] }
  const done = board.sections.find(s => /^done/i.test(s.title))
  const key = (ref: Raw['ref']) =>
    typeof ref === 'string'
      ? ref.trim()
      : ref?.kind === 'pr'
        ? `pr:${ref.repo ?? ''}#${String(ref.number)}`
        : ref?.kind === 'agent'
          ? `agent:${ref.id ?? ''}`
          : ''
  let changed = 0
  for (const section of board.sections) {
    section.items = section.items.filter(raw => {
      const outcome = typeof raw === 'object' && raw !== null ? outcomes.get(key(raw.ref)) : undefined
      if (outcome === undefined || raw.state === 'done' || (raw.state === outcome.state && raw.note === outcome.note)) return true
      Object.assign(raw, outcome)
      changed += 1
      if (outcome.state !== 'done' || done === undefined || done === section) return true
      done.items.push(raw)
      return false
    })
  }
  if (changed > 0) board.updated = updated

  return { text: JSON.stringify(board, null, 2), changed }
}
