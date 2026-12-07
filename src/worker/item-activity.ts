import type { OrcaWorkerApi } from 'orca/worker'
import type { Snapshot } from '../protocol'
import type { Computer, ItemEvent, Source } from '../core/model'
import { openBoard } from './board-file'
import { requestMove } from './bot-message'
import { itemEvents } from '../core/normalize'
import { reader, source } from './sources/read'

/** The newest events of one Item, read with `orca bot item show`. */
export function itemActivity(
  path: string,
  computers: Computer[],
  input: { computer: string; uid: string },
): Promise<Source<ItemEvent[]>> {
  return source('orca bot item show', async () => {
    const computer = computers.find((c) => c.key === input.computer)
    if (!computer || computer.key.startsWith('federated:') || computer.unpaired)
      throw Error('Activity is unavailable for Items on ' + input.computer + '.')
    if (!/^[\w-]{1,80}$/.test(input.uid)) throw Error('Invalid Item id.')
    return reader('orca', path)(['bot', 'item', 'show', input.uid, '--environment', computer.key, '--json'], (value) =>
      itemEvents(value),
    )
  })
}

/** Requests for the Item drawer and the Fábrica sidebar panel. */
export function serveFabrica(
  orca: OrcaWorkerApi,
  demo: boolean,
  data: Snapshot,
  path: (key: string) => Promise<string>,
) {
  orca.panels.handle('item.activity', async (input) =>
    demo ? { ok: true as const, value: [] } : itemActivity(await path('orcaPath'), data.computers, input),
  )
  orca.panels.handle(
    'item.move',
    async (input) => demo || requestMove(await path('orcaPath'), data.computers, input, (m) => orca.log(m)),
  )
  orca.panels.handle('board.open', async () => {
    try {
      await openBoard(orca, demo ? null : await path('orcaPath'))
      orca.panels.post('board.focus', null)
      return { ok: true, message: 'Board opened.' }
    } catch (error) {
      return { ok: false, message: String(error) }
    }
  })
}
