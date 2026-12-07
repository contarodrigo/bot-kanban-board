// `orca plugin test .` runs this with Orca's panel runtime; plain `pnpm test` skips src/panel.
import { test } from 'vitest'
import { assert, mockHost, mount } from 'orca/testing'
import * as panel from './fabrica'

test('opens the board and saves the PAT through the worker without echoing it', async () => {
  const calls: string[] = []
  let configured = false
  const state = () => ({
    configured,
    source: configured ? 'panel' : 'none',
    orgs: ['arezzosa'],
    protection: 'os-keyring',
    status: configured ? 'Connected · 1 open PR' : 'Not configured',
  })
  const host = mockHost({
    requests: {
      'azure.config.get': () => state(),
      'azure.pat.set': ({ pat }: { pat: string }) => {
        calls.push('set:' + pat.length)
        configured = true
        return state()
      },
      'azure.pat.delete': () => {
        configured = false
        return state()
      },
      'board.open': () => {
        calls.push('open')
        return { ok: true, message: 'Board opened.' }
      },
    },
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'PAT: ausente' }))
  assert.ok(view.find({ text: /Organization: arezzosa/ }))

  await view.press({ text: 'Abrir Kanban' })
  assert.deepEqual(calls, ['open'])

  const secret = 'x'.repeat(52)
  await view.type({ label: 'Personal access token (Code: Read)' }, secret)
  await view.press({ text: 'Save PAT' })
  assert.deepEqual(calls, ['open', 'set:52'])
  assert.ok(view.find({ text: 'PAT: painel' }))
  assert.equal(view.valueOf({ label: 'Personal access token (Code: Read)' }), '')
  assert.ok(!JSON.stringify(view.tree()).includes(secret))
  assert.deepEqual(view.persisted.storage, {})

  await view.press({ text: 'Remove PAT' })
  assert.ok(view.find({ text: 'PAT: ausente' }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('shows a failed board open', async () => {
  const host = mockHost({
    requests: {
      'azure.config.get': () => ({
        configured: false,
        source: 'none',
        orgs: [],
        protection: 'unavailable',
        status: 'Not configured',
      }),
      'board.open': () => ({ ok: false, message: 'Board folder unavailable.' }),
    },
  })
  const view = await mount(panel, { host })
  await view.press({ text: 'Abrir Kanban' })
  assert.ok(view.find({ text: 'Board folder unavailable.' }))
  assert.ok(view.find({ text: /no OS key store/ }))
  await view.unmount()
})

test('shows a Keychain PAT without offering to remove it', async () => {
  const host = mockHost({
    requests: {
      'azure.config.get': () => ({
        configured: true,
        source: 'keychain',
        orgs: ['arezzosa'],
        protection: 'os-keyring',
        status: 'Connected · 1 open PR',
      }),
    },
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'PAT: Keychain' }))
  assert.ok(view.find({ text: /macOS Keychain item azure-devops-pat/ }))
  assert.equal(view.find({ text: 'Remove PAT' }), null)
  await view.unmount()
})
