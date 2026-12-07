// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { demoBoard } from '../src/demo'
import { allView } from '../src/core/board'
import { parseActions } from '../src/core/actions'
import { readMergeSettings } from '../editor/settings'

afterEach(() => {
  window.dispatchEvent(new Event('resize'))
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.doUnmock('../src/core/flags')
})

it.each([false, true])('renders item actions and drag handles with itemStatusActions=%s', async (enabled) => {
  vi.resetModules()
  vi.doMock('../src/core/flags', () => ({ itemStatusActions: enabled }))
  vi.stubGlobal('orca', { storage: { get: async () => null }, plugin: { on: vi.fn() } })
  const { view } = await import('../editor/render')
  const board = view(
    { version: 1, current: allView, views: [] },
    await readMergeSettings(true),
    { state: parseActions(null), save: async () => {} },
    new Set(),
  )
  const data = demoBoard()
  board.draw(data)
  const card = (lane: string) => document.querySelector<HTMLElement>(`[data-key="${lane}"] article`)!
  expect(card('needs_you').draggable).toBe(enabled)
  expect(card('closed').draggable).toBe(false)
  expect(card('prs').draggable).toBe(true)
  card('needs_you').querySelector<HTMLButtonElement>('.more')!.click()
  const menu = document.querySelector('[role="menu"]')!
  const common = ['Snooze›', 'Open chat in Orca↵']
  expect([...menu.children].map((row) => row.textContent)).toEqual(
    enabled
      ? [
          'Move to',
          '✓ Needs youN',
          'In progressP',
          'WaitingW',
          '',
          'CompleteD',
          'Cancel…⌫',
          'Sem bot dono identificável para #' +
            card('needs_you').querySelector('.ref')!.textContent!.slice(1) +
            ': abra o chat do bot no Orca e peça por lá.',
          '',
          ...common,
        ]
      : common,
  )
  data.sources.orca.status = 'stale'
  board.draw(data)
  expect(card('needs_you').draggable).toBe(false)
})

async function boardWithOwners(request: (method: string, input: unknown) => unknown) {
  vi.resetModules()
  vi.stubGlobal('orca', {
    storage: { get: async () => null, set: async () => {} },
    plugin: { on: vi.fn(), request: async (method: string, input: unknown) => request(method, input) },
  })
  const { view } = await import('../editor/render')
  const store = { state: parseActions(null), save: async () => {} }
  const board = view({ version: 1, current: allView, views: [] }, await readMergeSettings(true), store, new Set())
  const data = demoBoard()
  for (const c of data.computers) if (c.source.ok) for (const b of c.source.value.bots) b.home = '/bots/' + b.name
  board.draw(data)
  return { board, data, store }
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
const first = () => document.querySelector<HTMLElement>('[data-key="needs_you"] article')!
function choose(label: string) {
  first().querySelector<HTMLButtonElement>('.more')!.click()
  const row = [...document.querySelectorAll<HTMLButtonElement>('[role="menu"] button')].find((b) =>
    b.textContent?.startsWith(label),
  )!
  expect(row.disabled).toBe(false)
  row.click()
}

it('asks the owner bot to move an Item and shows the pending request until it lands', async () => {
  const calls: unknown[] = []
  const { board, data, store } = await boardWithOwners((method, input) => {
    calls.push([method, input])
    return method === 'item.move' ? true : null
  })
  choose('In progress')
  await flush()
  const sent = (calls.find((c) => (c as [string])[0] === 'item.move') as [string, { bot: string; number: number }])[1]
  const item = data.computers
    .flatMap((c) => (c.source.ok ? c.source.value.items : []))
    .find((i) => i.bot === sent.bot && i.number === sent.number)!
  expect(item.status).toBe('needs_you')
  expect(sent).toEqual({ computer: item.computer, bot: item.bot, number: item.number, target: 'in_progress' })
  expect(document.querySelector('#notice')?.textContent).toContain('Movimento pedido ao ' + item.bot)
  board.draw(data)
  const moved = [...document.querySelectorAll('article')].find((a) => a.textContent?.includes('#' + item.number))!
  expect(moved.textContent).toContain('Movimento pedido ao ' + item.bot)
  item.status = 'in_progress'
  board.draw(JSON.parse(JSON.stringify(data)))
  expect(Object.keys(store.state.moves)).toEqual([])
})

it('asks for a reason before canceling and drops an unanswered request after the timeout', async () => {
  const calls: unknown[] = []
  const { board, data, store } = await boardWithOwners((method, input) => {
    if (method === 'item.move') calls.push(input)
    return method === 'item.move' ? true : null
  })
  choose('Cancel')
  const field = document.querySelector<HTMLInputElement>('dialog input')!
  field.value = 'Duplicado'
  field.form!.requestSubmit()
  await flush()
  expect(calls).toMatchObject([{ target: 'canceled', reason: 'Duplicado' }])
  const [key] = Object.keys(store.state.moves)
  store.state.moves[key!]!.at -= 11 * 60_000
  board.draw(JSON.parse(JSON.stringify(data)))
  expect(store.state.moves).toEqual({})
  expect(document.querySelector('#notice')?.textContent).toContain('não aplicou o movimento')
})

it('keeps the Item unchanged when the request fails', async () => {
  const { store } = await boardWithOwners((method) => (method === 'item.move' ? false : null))
  choose('Waiting')
  await flush()
  expect(store.state.moves).toEqual({})
  expect(document.querySelector('#notice')?.textContent).toContain('Não foi possível pedir')
})
