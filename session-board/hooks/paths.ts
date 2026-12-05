import type { EngineInterface } from 'claude-code'

/**
 * The plugin data folder Claude Code keeps for this plugin when it is installed
 * from the session-kit marketplace: `${CLAUDE_PLUGIN_DATA}` is this folder. It
 * stays across plugin updates, unlike the plugin's own folder, and is removed
 * when the plugin is uninstalled for the last time.
 *
 * Each project has its own board in it: `boards/<slug>-<hash>.json`, keyed by
 * the project root (the git top level, else the session's folder).
 *
 * The same rule is spelled in idle-compact/hooks/register.ts and in
 * session-board/tools/boardpath.py; change all three together.
 */
export const DATA_ID = 'session-board-session-kit'
/** Where versions before 0.3.0 kept the one board every project shared. */
export const GLOBAL_FILE = 'board.json'
export const LEGACY_GLOBAL_FILE = 'board.legacy.json'

/** `$CLAUDE_CONFIG_DIR`, else `$HOME/.claude`. */
export async function configDir($: EngineInterface): Promise<string> {
  const dir = await $.env.get('CLAUDE_CONFIG_DIR')
  if (dir !== undefined && dir !== '') return dir.replace(/\/+$/, '')
  const home = (await $.env.get('HOME')) ?? ''

  return `${home}/.claude`
}

export async function dataDir($: EngineInterface): Promise<string> {
  return `${await configDir($)}/plugins/data/${DATA_ID}`
}

/** 32-bit FNV-1a over the text's code points, as 8 hex digits. */
export function hash8(text: string): string {
  let h = 0x811c9dc5
  for (const ch of text) {
    h ^= ch.codePointAt(0) ?? 0
    h = Math.imul(h, 0x01000193) >>> 0
  }

  return h.toString(16).padStart(8, '0')
}

/** `my-shop-1a2b3c4d` for `/work/My Shop`: readable, and unique by the hash. */
export function projectKey(root: string): string {
  const trimmed = root.replace(/\/+$/, '')
  const base = trimmed.slice(trimmed.lastIndexOf('/') + 1)
  const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'project'

  return `${slug}-${hash8(trimmed || '/')}`
}

/** The git top level of the session's folder, else the folder itself. */
export async function projectRoot($: EngineInterface): Promise<string> {
  const cwd = await $.session.cwd()
  try {
    const git = await $.process.run(['git', 'rev-parse', '--show-toplevel'], { cwd, timeoutMs: 5_000 })
    const top = git.stdout.trim()
    if (git.exitCode === 0 && top !== '') return top
  } catch {
    // No git, or not allowed: the folder is the project.
  }

  return cwd
}

/** Where this project's board lives: `<data dir>/boards/<slug>-<hash>.json`. */
export async function boardPath($: EngineInterface): Promise<string> {
  return `${await dataDir($)}/boards/${projectKey(await projectRoot($))}.json`
}

/** Where versions before 0.1.0 kept the board: inside the plugin's own folder. */
export function legacyPath($: EngineInterface): string {
  return `${$.plugin.root}/data/board.json`
}

export function templatePath($: EngineInterface): string {
  return `${$.plugin.root}/data/board.template.json`
}

/**
 * Makes sure this project's board exists: left alone when it is there. Else
 * the one global board of earlier versions moves into the first project that
 * opens (renamed to `board.legacy.json` after the copy, so other projects start
 * empty); else a board from inside the plugin folder is copied; else the
 * template seeds it. Answers which happened.
 */
export async function ensureBoard(
  $: EngineInterface,
  path: string,
): Promise<'kept' | 'migrated' | 'seeded'> {
  if (await $.fs.exists(path)) return 'kept'
  const global = `${await dataDir($)}/${GLOBAL_FILE}`
  if (await $.fs.exists(global)) {
    await $.fs.write(path, await $.fs.read(global))
    // Another session may have moved it a moment ago: the copy stands either way.
    await $.fs.rename(global, `${await dataDir($)}/${LEGACY_GLOBAL_FILE}`).catch(() => undefined)

    return 'migrated'
  }
  const legacy = legacyPath($)
  if (await $.fs.exists(legacy)) {
    await $.fs.write(path, await $.fs.read(legacy))

    return 'migrated'
  }
  await $.fs.write(path, await $.fs.read(templatePath($)))

  return 'seeded'
}

/** The current local time as `YYYY-MM-DD HH:MM`, in the machine's own time zone. */
export function localStamp(date = new Date()): string {
  return date.toLocaleString('sv-SE').slice(0, 16)
}
