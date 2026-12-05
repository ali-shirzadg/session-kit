/**
 * What a line on the board is: running now, waiting on the person, still to
 * do, tied to a date, being watched, or finished.
 */
export type BoardItemState = 'run' | 'you' | 'todo' | 'date' | 'watch' | 'done'

/**
 * What a line is about, so `/board sync` can look it up: a pull request, or a
 * subagent of this session by its id.
 */
export type BoardRef = { kind: 'pr'; repo: string; number: number } | { kind: 'agent'; id: string }

/**
 * `auto` marks a line `/board check` wrote (the next check replaces it) or a
 * live agent the pane draws on its own (never stored).
 */
export type BoardItem = { state: BoardItemState; text: string; note?: string; auto?: boolean; ref?: BoardRef }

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

/** A subagent at work, as the pane last saw `$.agent.list()`. */
export type LiveAgent = { id: string; label: string }

/** What the pane reads beside the board: the agents at work and the minute it last looked. */
export type Live = { agents: LiveAgent[]; now: number }

declare module 'claude-code' {
  interface PluginState {
    'session-board': { board: Board; live: Live }
  }
}
