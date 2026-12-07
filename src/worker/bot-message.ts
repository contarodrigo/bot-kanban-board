import { randomUUID } from 'node:crypto'
import type { Computer } from '../core/model'
import type { BotMessage, MoveRequest } from '../protocol'
import { withTerminal } from './terminal'

export async function sendBotMessage(path: string, computers: Computer[], input: BotMessage, log: (s: string) => void) {
  return sendOrchestration(
    path,
    computers,
    input.computer,
    input.botName,
    ['--chat', 'new', '--type', 'question', '--subject', input.subject, '--body', input.body],
    log,
  )
}

export const moveLabels: Record<MoveRequest['target'], string> = {
  planned: 'planned',
  waiting: 'waiting',
  needs_you: 'needs-you',
  in_progress: 'in-progress',
  done: 'done',
  canceled: 'canceled',
}
/** `orca orchestration send` flags asking the owner bot to change its own Item. */
export function moveArgs(input: MoveRequest) {
  const status = moveLabels[input.target]
  const command =
    input.target === 'done'
      ? `orca bot item done ${input.number}`
      : input.target === 'canceled'
        ? `orca bot item cancel ${input.number}`
        : `orca bot item set ${input.number} --status ${status}`
  const body = [
    `Pedido do owner pelo Kanban: mude o status do item ${input.number} para ${status} (${command}).`,
    input.reason ? 'Motivo: ' + input.reason : '',
    'Se não fizer sentido, responda por quê.',
  ]
    .filter(Boolean)
    .join('\n')
  return [
    '--type',
    'handoff',
    '--item',
    String(input.number),
    '--subject',
    `Mover item ${input.number} para ${status}`,
    '--body',
    body,
  ]
}
export function requestMove(path: string, computers: Computer[], input: MoveRequest, log: (s: string) => void) {
  return sendOrchestration(path, computers, input.computer, input.bot, moveArgs(input), log)
}

/** Runs `orca orchestration send --to bot:<name> …` from a terminal in the bot's home workspace. */
export async function sendOrchestration(
  path: string,
  computers: Computer[],
  computer: string,
  botName: string,
  extra: string[],
  log: (s: string) => void,
) {
  const roster = computers.find((c) => c.key === computer)?.source
  const bot = roster?.ok && roster.value.bots.find((b) => b.name === botName)
  if (!bot || !roster || !roster.ok) {
    log('Bot message recipient unavailable')
    return false
  }
  const home = bot.home ?? roster.value.workspaces.find((w) => w.bot === bot.name && w.home)?.home
  if (!home) {
    log('Bot workspace unavailable')
    return false
  }
  const marker = 'BOARDRESULT' + randomUUID()
  // NUL-delimited arguments preserve whitespace and shell metacharacters.
  // The recipient terminal sees only a static bash script, base64 and the marker.
  const args = ['--to', 'bot:' + bot.name, ...extra]
  const payload = Buffer.from(args.join('\0') + '\0').toString('base64')
  const script = [
    'args=()',
    'while IFS= read -r -d "" arg; do args+=("$arg"); done < <(printf "%s" "$1" | base64 --decode)',
    'orca orchestration send "${args[@]}"',
    'printf "\\n%s%d\\n" "$2" "$?"',
  ].join('; ')
  const command = `bash -c '${script}' _ ${payload} ${marker}`
  try {
    return await withTerminal(path, computer, home, 'Board message', command, async ({ until }) => {
      const output = await until(new RegExp('^' + marker + '[0-9]+$'), 60000)
      if (output.at(-1) !== marker + '0') throw Error(output.slice(-12).join('\n'))
      return true
    })
  } catch (error) {
    log(String(error))
    return false
  }
}
