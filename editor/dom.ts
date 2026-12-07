import { trafficReport } from './storage'
import { cached, persist } from './frame-cache'
import { botKey, type Computer, type PullRequest } from '../src/core/model'
import { stageLabels } from '../src/core/azure'
import { panelRequest } from './panel-request'
import type { Failure } from '../src/core/model'
function hideIds(text: string) {
  return text.replace(
    /\b(?:orca_session_id|session|folder|dispatch|workspace|bot|id):[^\s,)]+|\b(?:ctx|task|term|run|dispatch|session)_[\w-]+|\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/gi,
    '…',
  )
}
export function describeFailure(f: Pick<Failure, 'command' | 'message' | 'next'>) {
  return hideIds([f.command, f.message, f.next].join(' · '))
}
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = className
  return node
}
export function button(label: string, action: (event: MouseEvent) => unknown, className = '') {
  const b = el('button', label, className)
  b.type = 'button'
  b.onclick = (e) => {
    void Promise.resolve(action(e)).catch(notice)
  }
  return b
}
let noticeTimer: ReturnType<typeof setTimeout>
export function notice(error: unknown) {
  let node = document.querySelector<HTMLElement>('#notice')
  if (!node) {
    node = el('output')
    node.id = 'notice'
    node.setAttribute('role', 'status')
    document.body.append(node)
  }
  clearTimeout(noticeTimer)
  node.textContent = hideIds(String(error))
  noticeTimer = setTimeout(() => node.replaceChildren(), 6500)
}
export const labels = {
  closed: 'Closed',
  done: 'Completed',
  canceled: 'Cancelled',
  planned: 'Planned',
  needs_you: 'Needs you',
  in_progress: 'In progress',
  waiting: 'Waiting',
  triage: 'Triagem',
  prs: 'Pull requests',
  merged: 'Merged',
}
export function conflictPill() {
  return el('mark', 'Conflict', 'conflict')
}
export function prPill(pr: Pick<PullRequest, 'draft' | 'mergeable' | 'azure'>) {
  if (pr.azure) return el('mark', stageLabels[pr.azure.stage], pr.azure.stage)
  if (pr.draft) return el('mark', 'Draft', 'draft')
  if (pr.mergeable === 'CONFLICTING') return conflictPill()
  return el('mark', pr.mergeable === 'MERGEABLE' ? 'Ready to merge' : 'Ready for review', 'ready')
}
export async function openExternal(url: string) {
  if (new URL(url).protocol !== 'https:') throw Error('Invalid link URL')
  const result = await orca.shell?.openExternal(url)
  if (!result?.opened) notice('The link did not open. Allow it in Orca and try again.')
}
export function externalLink(label: string, url: string) {
  const link = el('a', label)
  link.href = url
  link.target = '_blank'
  link.rel = 'noopener'
  link.onclick = (event) => {
    event.preventDefault()
    void openExternal(url).catch(notice)
  }
  return link
}
export function external(label: string, url: string) {
  return button(label, () => openExternal(url))
}
let pictureEpoch = ''
let pictures: Record<string, string> = {}
const pendingPictures = new Map<string, Promise<void>>()
const checked = new Set<string>()
export function loadPictures(computers: Computer[], epoch: string, fetchMissing = true) {
  if (epoch !== pictureEpoch) {
    pictureEpoch = epoch
    const saved = cached<{ epoch: string; pictures: Record<string, string> }>('board-avatars')
    pictures = saved?.epoch === epoch ? saved.pictures : {}
    checked.clear()
    pendingPictures.clear()
  }
  if (!fetchMissing) return
  const keys = computers
    .flatMap((c) => (c.source.ok ? c.source.value.bots.map((b) => botKey(c.key, b.name)) : []))
    .filter((k) => !pictures[k] && !checked.has(k))
  if (!keys.length) return
  async function load() {
    let remaining = keys
    while (remaining.length && epoch === pictureEpoch) {
      const result = await panelRequest('avatars.get', { keys: remaining, ...trafficReport() }, { timeoutMs: 120000 })
      if (epoch !== pictureEpoch) return
      for (const [key, data] of Object.entries(result.avatars)) pictures[key] = 'data:image/png;base64,' + data
      remaining = result.remaining
    }
    persist('board-avatars', { epoch, pictures })
  }
  const job = load().catch((error) => {
    for (const key of keys) checked.delete(key)
    notice(error)
  })
  for (const key of keys) {
    pendingPictures.set(key, job)
    checked.add(key)
  }
}
export function badge(computer: string, bot: string) {
  const span = el(
    'span',
    bot
      .split(/\s+/)
      .map((s) => s[0])
      .join('')
      .slice(0, 2),
    'avatar',
  )
  const hash = Array.from(bot).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0)
  span.style.setProperty('--tint', 'var(--' + ['needs_you', 'in_progress', 'waiting', 'prs'][hash % 4] + ')')
  const key = JSON.stringify([computer, bot])
  void Promise.resolve(pendingPictures.get(key)).then(() => {
    const src = pictures[key]
    if (!src) return
    const img = new Image()
    img.alt = ''
    img.onload = () => span.replaceChildren(img)
    img.src = src
  })
  return span
}

export function patch(parent: HTMLElement, children: HTMLElement[]) {
  for (const [index, node] of children.entries()) {
    if (parent.children[index] !== node) parent.insertBefore(node, parent.children[index] ?? null)
  }
  while (parent.children.length > children.length) parent.lastElementChild?.remove()
}
