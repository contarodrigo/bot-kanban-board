import { itemKey, prKey, type Item, type MappedPr } from '../src/core/model'
import { button, el } from './dom'
import { reviewSummary } from '../src/core/azure'
import { prStats } from '../src/core/presentation'
import type { PullRequest } from '../src/core/model'

/** Azure DevOps cards show reviews and builds instead of diff counts. */
export function azureStats(row: PullRequest, stats: HTMLElement) {
  const { check, failed } = prStats(row)
  stats.append(el('span', 'Azure DevOps', 'provider'), ' · ', row.azure ? reviewSummary(row.azure) : '')
  if (check) stats.append(' · ', el('span', check, failed ? 'failed' : ''))
  return stats
}
export function appendCardLinks(
  links: (Item | MappedPr)[],
  cards: Map<string, HTMLElement>,
  node: HTMLElement,
  stats: HTMLElement,
) {
  for (const link of links) {
    const item = 'status' in link,
      k = item ? itemKey(link) : prKey(link)
    if (item) stats.append(' · ')
    const parent = item ? stats : node
    parent.append(
      button(
        item ? 'for #' + link.number : k,
        (e) => {
          e.stopPropagation()
          const target = cards.get(k)
          target?.scrollIntoView({ block: 'nearest' })
          target?.focus()
        },
        'link',
      ),
    )
  }
}
