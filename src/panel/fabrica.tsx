// Right sidebar panel: opens the board and shows whether the Azure DevOps PAT is in the Keychain.
// Orca strips the types and compiles the JSX when the panel loads.
import { atom, Badge, Button, Heading, plugin, read, Row, set, Stack, Text, type PanelContext } from 'orca'
import type { AzureConfigState } from '../protocol'

export const setupCommand = 'security add-generic-password -a "$USER" -s azure-devops-pat -l "Azure DevOps PAT" -w'
const config = atom<AzureConfigState | null>(null)
const message = atom<string | null>(null)

async function openBoard() {
  set(message, null)
  const result = await plugin.request('board.open')
  if (!result.ok) set(message, result.message)
}

async function check() {
  try {
    set(config, await plugin.request('azure.config.get'))
  } catch {
    set(config, { configured: false, source: 'none', orgs: [], status: 'Worker unavailable' })
  }
}

export function setup(ctx: PanelContext): void {
  void check()
  void ctx
}

export default function Panel() {
  const state = read(config)
  const note = read(message)
  return (
    <Stack gap="md">
      <Heading>Fábrica</Heading>
      <Button icon="layers" onPress={openBoard}>
        Abrir Kanban
      </Button>
      {note ? (
        <Text tone="danger" size="xs">
          {note}
        </Text>
      ) : null}
      <Stack gap="sm">
        <Row justify="between">
          <Heading level={3}>Azure DevOps</Heading>
          <Badge tone={state?.configured ? 'success' : 'neutral'}>
            {state === null ? '…' : state.configured ? 'PAT: Keychain' : 'PAT: ausente'}
          </Badge>
        </Row>
        {state && !state.configured ? (
          <Text muted size="xs">
            {'Configure no Terminal: ' + setupCommand}
          </Text>
        ) : null}
        <Text muted size="xs">
          {'Organização: ' + (state?.orgs.join(', ') || 'qualquer') + ' · muda em Settings › Plugins.'}
        </Text>
        {state?.configured ? <Text size="xs">{state.status}</Text> : null}
        <Button variant="ghost" size="sm" onPress={check}>
          Verificar de novo
        </Button>
      </Stack>
    </Stack>
  )
}
