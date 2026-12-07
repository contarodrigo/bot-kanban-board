// `orca plugin test .` runs this with Orca's panel runtime; plain `pnpm test` skips src/panel.
import { test } from 'vitest'
import { assert, mockHost, mount } from 'orca/testing'
import * as panel from './fabrica'

const state = (configured: boolean) => ({
  configured,
  source: configured ? 'keychain' : 'none',
  orgs: ['arezzosa'],
  status: configured ? 'Connected · 1 open PR' : 'Not configured',
})

test('opens the board and shows a Keychain PAT without a PAT field', async () => {
  const calls: string[] = []
  const host = mockHost({
    requests: {
      'azure.config.get': () => state(true),
      'board.open': () => {
        calls.push('open')
        return { ok: true, message: 'Board opened.' }
      },
    },
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'PAT: Keychain' }))
  assert.ok(view.find({ text: /Organização: arezzosa/ }))
  assert.equal(view.find({ type: 'Input' }), null)
  assert.equal(view.find({ text: /Save PAT|Remove PAT/ }), null)
  assert.equal(view.find({ text: /security add-generic-password/ }), null)
  await view.press({ text: 'Abrir Kanban' })
  assert.deepEqual(calls, ['open'])
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('shows the setup command when the PAT is missing and checks again', async () => {
  let configured = false
  const host = mockHost({
    requests: {
      'azure.config.get': () => state(configured),
      'board.open': () => ({ ok: false, message: 'Board folder unavailable.' }),
    },
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'PAT: ausente' }))
  assert.ok(view.find({ text: new RegExp(panel.setupCommand.replace(/[$"]/g, '.')) }))
  await view.press({ text: 'Abrir Kanban' })
  assert.ok(view.find({ text: 'Board folder unavailable.' }))
  configured = true
  await view.press({ text: 'Verificar de novo' })
  assert.ok(view.find({ text: 'PAT: Keychain' }))
  await view.unmount()
})
