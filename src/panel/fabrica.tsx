// Right sidebar panel: opens the board and stores the Azure DevOps PAT in the plugin's secrets.
// Orca strips the types and compiles the JSX when the panel loads.
import { atom, Badge, Button, Heading, Input, plugin, read, Row, set, Stack, Text, type PanelContext } from 'orca'
import type { AzureConfigState } from '../protocol'

const sourceLabels: Record<AzureConfigState['source'], string> = {
  panel: 'PAT: painel',
  keychain: 'PAT: Keychain',
  none: 'PAT: ausente',
}
const config = atom<AzureConfigState | null>(null)
const draft = atom('')
const message = atom<{ text: string; tone: 'neutral' | 'success' | 'danger' } | null>(null)

async function openBoard() {
  set(message, null)
  const result = await plugin.request('board.open')
  if (!result.ok) set(message, { text: result.message, tone: 'danger' })
}

async function savePat() {
  const pat = read(draft).trim()
  if (!pat) return
  try {
    set(config, await plugin.request('azure.pat.set', { pat }))
    set(draft, '')
    set(message, { text: 'PAT saved in Orca secrets.', tone: 'success' })
  } catch (error) {
    set(message, { text: error instanceof Error ? error.message : String(error), tone: 'danger' })
  }
}

async function removePat() {
  set(config, await plugin.request('azure.pat.delete'))
  set(message, { text: 'PAT removed.', tone: 'neutral' })
}

export function setup(ctx: PanelContext): void {
  void plugin
    .request('azure.config.get')
    .then((value) => set(config, value))
    .catch(() =>
      set(config, {
        configured: false,
        source: 'none',
        orgs: [],
        protection: 'unknown',
        status: 'Worker unavailable',
      }),
    )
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
      <Stack gap="sm">
        <Row justify="between">
          <Heading level={3}>Azure DevOps</Heading>
          <Badge tone={state?.configured ? 'success' : 'neutral'}>
            {state === null ? '…' : sourceLabels[state.source]}
          </Badge>
        </Row>
        <Text muted size="xs">
          {'Organization: ' + (state?.orgs.join(', ') || 'any') + ' · change it in Orca Settings › Plugins.'}
        </Text>
        {state ? <Text size="xs">{state.status}</Text> : null}
        <Input
          label="Personal access token (Code: Read)"
          type="password"
          value={read(draft)}
          onChange={(value) => set(draft, value)}
          onSubmit={savePat}
        />
        <Row gap="xs">
          <Button variant="solid" onPress={savePat}>
            Save PAT
          </Button>
          {state?.source === 'panel' ? (
            <Button variant="ghost" tone="danger" onPress={removePat}>
              Remove PAT
            </Button>
          ) : null}
        </Row>
        {state?.source === 'keychain' ? (
          <Text muted size="xs">
            Using the macOS Keychain item azure-devops-pat. A PAT saved here takes precedence.
          </Text>
        ) : null}
        {state?.protection === 'unavailable' ? (
          <Text tone="warning" size="xs">
            This computer has no OS key store, so Orca cannot save secrets.
          </Text>
        ) : null}
        {note ? (
          <Text tone={note.tone} size="xs">
            {note.text}
          </Text>
        ) : null}
      </Stack>
    </Stack>
  )
}
