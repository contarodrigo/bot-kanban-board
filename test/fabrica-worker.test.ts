import { describe, expect, it, vi } from 'vitest'
import { keychainReader, keychainService } from '../src/worker/keychain'
import { moveArgs } from '../src/worker/bot-message'
import { azureSync } from '../src/worker/azure-sync'
import type { Snapshot } from '../src/protocol'

type Callback = (error: Error | null, stdout: string) => void
const fakeExec = (stdout: string, error: Error | null = null) =>
  vi.fn((_file: string, _args: string[], _options: { timeout: number }, callback: Callback) => callback(error, stdout))

describe('Keychain PAT', () => {
  it('reads the generic password without a shell and caches it in memory', async () => {
    const exec = fakeExec('token-value\n')
    const read = keychainReader(exec, 'darwin')
    expect(await read()).toBe('token-value')
    expect(await read()).toBe('token-value')
    expect(exec).toHaveBeenCalledTimes(1)
    expect(exec.mock.calls[0]!.slice(0, 2)).toEqual([
      'security',
      ['find-generic-password', '-s', keychainService, '-w'],
    ])
  })
  it('is null when the item is missing, empty or on Linux', async () => {
    expect(await keychainReader(fakeExec('', Error('not found')), 'darwin')()).toBeNull()
    expect(await keychainReader(fakeExec('  \n'), 'darwin')()).toBeNull()
    const exec = fakeExec('token')
    expect(await keychainReader(exec, 'linux')()).toBeNull()
    expect(exec).not.toHaveBeenCalled()
  })
})

function fakeOrca(secret: string | null) {
  const handlers = new Map<string, (input?: unknown) => unknown>()
  const logs: string[] = []
  const orca = {
    secrets: { get: async () => secret, set: vi.fn(), delete: vi.fn() },
    host: { call: async () => ({ status: 'os-keyring' }) },
    panels: { handle: (name: string, handler: (input?: unknown) => unknown) => handlers.set(name, handler) },
    log: (message: string) => logs.push(message),
  }
  return { orca, handlers, logs }
}
const empty = () =>
  ({
    sources: { orca: { status: 'fresh', at: 1 }, github: { status: 'fresh', at: 1 } },
    computers: [],
    prs: [],
    merged: [],
    total: 0,
  }) as unknown as Snapshot

describe('PAT source order', () => {
  it.each([
    ['panel-secret', 'keychain-secret', 'panel'],
    [null, 'keychain-secret', 'keychain'],
    [null, null, 'none'],
  ] as const)('panel=%s keychain=%s → %s', async (panel, keychain, source) => {
    const { orca, handlers, logs } = fakeOrca(panel)
    const sync = azureSync(
      orca as never,
      empty(),
      () => ({ azureOrg: 'arezzosa' }),
      vi.fn(),
      vi.fn(),
      async () => keychain,
    )
    await sync.refresh()
    const state = (await handlers.get('azure.config.get')!()) as Record<string, unknown>
    expect(state).toMatchObject({ source, configured: source !== 'none', orgs: ['arezzosa'] })
    const shown = JSON.stringify(state) + logs.join(' ')
    expect(shown).not.toContain('secret')
  })
})

describe('move request', () => {
  it('hands the move to the owner bot on its Item', () => {
    expect(moveArgs({ computer: 'local', bot: 'DevBack', number: 3, target: 'in_progress' })).toEqual([
      '--type',
      'handoff',
      '--item',
      '3',
      '--subject',
      'Mover item 3 para in-progress',
      '--body',
      'Pedido do owner pelo Kanban: mude o status do item 3 para in-progress (orca bot item set 3 --status in-progress).\nSe não fizer sentido, responda por quê.',
    ])
  })
  it('uses done and cancel, with the reason', () => {
    expect(moveArgs({ computer: 'local', bot: 'QA', number: 7, target: 'done' })[7]).toContain('orca bot item done 7')
    const cancel = moveArgs({ computer: 'local', bot: 'QA', number: 7, target: 'canceled', reason: 'Duplicado' })
    expect(cancel[5]).toBe('Mover item 7 para canceled')
    expect(cancel[7]).toContain('orca bot item cancel 7')
    expect(cancel[7]).toContain('Motivo: Duplicado')
  })
})
