import { isClosed, itemKey, prKey, type Item, type MappedPr } from '../src/core/model'
import { button, el, labels } from './dom'
import { readiness, workItemLinks } from '../src/core/triage'
import { itemStatusActions } from '../src/core/flags'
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

/** Work Item link, readiness badge and release action shown on Triagem cards. */
export function triageSection(
  row: Item,
  actions: {
    move: (item: Item, target: 'in_progress') => void
    ownerHint: (item: Item) => string
    pending: (item: Item) => string
  },
) {
  const box = el('div', '', 'triage')
  for (const link of workItemLinks(row)) {
    const a = el('a', 'WI #' + link.id, 'wi-link') as HTMLAnchorElement
    a.href = link.url
    a.target = '_blank'
    a.rel = 'noreferrer'
    a.title = link.url
    a.onclick = (e) => e.stopPropagation()
    box.append(a)
  }
  const ready = readiness(row.description)
  if (ready) box.append(el('mark', 'Pronto: ' + ready.done + '/' + ready.total, ready.ready ? 'approved' : 'draft'))
  if (itemStatusActions) {
    const hint = actions.ownerHint(row)
    const release = button(
      'Liberar para a fábrica',
      (e) => {
        e.stopPropagation()
        actions.move(row, 'in_progress')
      },
      'release',
    )
    release.disabled = !!hint || !!actions.pending(row)
    if (hint) release.title = hint
    box.append(release)
  }
  return box
}

/** Closed Items show their final status; Planned Items belong to Triagem. */
export function itemMarks(row: Item, actions: Parameters<typeof triageSection>[1]) {
  if (isClosed(row.status)) return [el('mark', labels[row.status as 'done' | 'canceled'])]
  return row.status === 'planned' ? [triageSection(row, actions)] : []
}
