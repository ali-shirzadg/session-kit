import type { EngineInterface } from 'claude-code'

/**
 * The plugin data folder Claude Code keeps for this plugin when it is installed
 * from the session-kit marketplace: `${CLAUDE_PLUGIN_DATA}` is this folder. It
 * stays across plugin updates, unlike the plugin's own folder, and is removed
 * when the plugin is uninstalled for the last time.
 *
 * Each project has its own board there, under `boards/`. The same rule is
 * spelled in idle-compact/hooks/register.ts and in
 * session-board/tools/board_path.py; change all three together.
 */
export const DATA_ID = 'session-board-session-kit'

/** `$CLAUDE_CONFIG_DIR`, else `$HOME/.claude`. */
export async function configDir($: EngineInterface): Promise<string> {
  const dir = await $.env.get('CLAUDE_CONFIG_DIR')
  if (dir !== undefined && dir !== '') return dir.replace(/\/+$/, '')
  const home = (await $.env.get('HOME')) ?? ''

  return `${home}/.claude`
}

async function dataDir($: EngineInterface): Promise<string> {
  return `${await configDir($)}/plugins/data/${DATA_ID}`
}

/**
 * The project a session works in: the repository's main working tree, so its
 * worktrees and subfolders share one board, else the session's project root.
 * A shell `cd` does not change it.
 */
export async function projectRoot($: EngineInterface): Promise<string> {
  const repo = await $.session.repo().catch(() => null)

  return repo?.root ?? (await $.session.root())
}

/** `<folder name>-<first 12 hex digits of the path's SHA-256>.json`: readable, and one per path. */
export async function boardName(projectPath: string): Promise<string> {
  const root = projectPath.replace(/\/+$/, '') || '/'
  const name = (root.split('/').at(-1) ?? '').replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 60) || 'root'
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(root))
  const hex = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')

  return `${name}-${hex.slice(0, 12)}.json`
}

/** Where this project's board lives: `<data folder>/boards/<name>-<hash>.json`. */
export async function boardPath($: EngineInterface): Promise<string> {
  return `${await dataDir($)}/boards/${await boardName(await projectRoot($))}`
}

/** Where this project's agent handoffs live: `<data folder>/handoffs/<name>-<hash>/`. */
export async function handoffDir($: EngineInterface): Promise<string> {
  return `${await dataDir($)}/handoffs/${(await boardName(await projectRoot($))).replace(/\.json$/, '')}`
}

/** The one board all projects shared before 0.2.0. Only `/board import` reads it. */
export async function sharedPath($: EngineInterface): Promise<string> {
  return `${await dataDir($)}/board.json`
}

export function templatePath($: EngineInterface): string {
  return `${$.plugin.root}/data/board.template.json`
}

/** Seeds the board file from the template unless it exists; answers whether it did. */
export async function ensureBoard($: EngineInterface, path: string): Promise<boolean> {
  if (await $.fs.exists(path)) return false
  await $.fs.write(path, await $.fs.read(templatePath($)))

  return true
}

/** The current local time as `YYYY-MM-DD HH:MM`, in the machine's own time zone. */
export function localStamp(date = new Date()): string {
  return date.toLocaleString('sv-SE').slice(0, 16)
}
