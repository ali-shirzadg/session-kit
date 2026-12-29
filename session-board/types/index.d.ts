/**
 * What a line on the board is: running now, waiting on the person, still to
 * do, tied to a date, being watched, or finished.
 */
export type BoardItemState = 'run' | 'you' | 'todo' | 'date' | 'watch' | 'done'

/** `auto` marks a line `/board check` wrote; the next check replaces it. */
export type BoardItem = { state: BoardItemState; text: string; note?: string; auto?: boolean }

/**
 * How a section behaves: `running` is drawn first while one of its lines runs
 * and hidden when none does; `monitor` is the one `/board check` refreshes.
 */
export type BoardSectionKind = 'running' | 'monitor'

export type BoardSection = { title: string; kind?: BoardSectionKind; items: BoardItem[] }

/**
 * The board as drawn; `check` is the script `/board check` runs, `problem`
 * says why the file could not be read.
 */
export type Board = {
  updated: string
  check?: string
  sections: BoardSection[]
  problem?: string
}

/** A subagent at work, as the pane draws it. Never written to the board file. */
export type LiveAgent = {
  id: string
  name: string
  model: string
  minutes: number
  kiloTokens: number
  isWaiting: boolean
}

/** `interrupted`: its session closed while it was at work. */
export type HandoffStatus = 'running' | 'completed' | 'failed' | 'stopped' | 'interrupted'

/** An agent that did not finish, shown for a while; its handoff is saved. */
export type EndedAgent = { id: string; name: string; status: HandoffStatus; at: number }

export type AgentsView = { live: LiveAgent[]; ended: EndedAgent[] }

declare module 'claude-code' {
  interface PluginState {
    'session-board': { board: Board; agents: AgentsView }
  }
}
