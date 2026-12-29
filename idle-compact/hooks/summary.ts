// What a compaction summary keeps. The order and the size cap follow the
// Claude cookbook's session memory recipe
// (https://platform.claude.com/cookbook/misc-session-memory-compaction).

const EXACT =
  'Copy exact values character for character, never rounded, shortened or described: branch names, commit SHAs, pull request and issue numbers, absolute paths, URLs, ports, ids, commands that worked, and measured numbers a later step needs.'

const MAIN_RULES = [
  'Write the summary for the assistant that continues this work, not for a reader. Rules for what it keeps:',
  '- When space is short, keep in this order: the person\'s corrections and standing limits, then errors and their fixes, then active work, then completed work.',
  '- Every limit, approval, refusal and open question of the person that still applies stays in their own words, with what it covers. Never widen an approval, and never record one the person did not give.',
  '- In the list of the person\'s messages, quote those that still matter: instructions in force, corrections, asks not yet finished. Fold the finished ones into one line per subject.',
  `- ${EXACT}`,
  '- For work in progress, give its branch, worktree, last commit, pull request, running agents or commands, what is verified, what is not, and the next step.',
  '- Name every task that is still open, offered or waiting on the person, however small. Dropping one loses it.',
  '- Completed work gets one line each: the result and where it is. Leave out file contents and command output that can be read again; give the path.',
  '- Keep each section under 500 words, shortening older content first. Carry forward from an earlier summary only what still applies.',
]

const WORKER_RULES = [
  'You are summarizing a subagent\'s own work so that it can finish its task. Rules for what the summary keeps:',
  '- The task as it was given, with every boundary it states (files, branches, ports, commands not to run), in its own words.',
  '- What was changed, file by file, and which checks ran with their real results.',
  '- What is left to do or check, and what the final report must contain.',
  `- ${EXACT}`,
  '- Leave out file contents and command output that can be read again; give the path.',
]

function boardRule(path: string): string {
  return `- The task list is on the session board, ${path}. Name that path and say to read it before continuing. The board can be behind, so still list every open item in a few words, above all what waits on the person; leave its details to the board. Say what was started, finished or decided after the board was last written.`
}

/**
 * The instructions for one compaction: what was asked for already (the text
 * after `/compact`, or another plugin's) first, then the kit's rules.
 */
export function summaryInstructions(asked: string | undefined, isSubagent: boolean, board?: string): string {
  const rules = isSubagent ? WORKER_RULES : board === undefined ? MAIN_RULES : [...MAIN_RULES, boardRule(board)]
  const text = rules.join('\n')
  const own = asked?.trim() ?? ''

  return own === '' ? text : `${own}\n\nWhere the lines above and these rules differ, the lines above win.\n\n${text}`
}
