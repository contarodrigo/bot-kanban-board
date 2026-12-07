import type { Item } from './model'

export interface WorkItemLink {
  id: number
  url: string
}
const pattern = /https:\/\/dev\.azure\.com\/[^/\s"'<>)]+\/[^/\s"'<>)]+\/_workitems\/edit\/(\d+)/g

/** Azure DevOps Work Item URLs from the Item's links and description, without duplicates. */
export function workItemLinks(item: Pick<Item, 'links' | 'description'>): WorkItemLink[] {
  const sources = [...(item.links ?? []).map((l) => l.ref), item.description ?? '']
  const found = new Map<number, string>()
  for (const source of sources)
    for (const m of source.matchAll(pattern)) {
      const id = Number(m[1])
      if (!found.has(id)) found.set(id, m[0])
    }
  return [...found].map(([id, url]) => ({ id, url }))
}

/** `Pronto: 3/5` line in the Item description. */
export function readiness(description: string | null): { done: number; total: number; ready: boolean } | null {
  const m = /^\s*Pronto:\s*(\d+)\s*\/\s*(\d+)\s*$/im.exec(description ?? '')
  if (!m) return null
  const done = Number(m[1]),
    total = Number(m[2])
  return { done, total, ready: done === total }
}
