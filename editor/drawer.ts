import { itemStatusActions } from '../src/core/flags'
import { panelRequest } from './panel-request'
import { el, button, labels, notice, prPill, external, externalLink, badge, describeFailure } from './dom'
import { stageLabels, voteLabel } from '../src/core/azure'
import { age, prStats } from '../src/core/presentation'
import { showFiles } from './diff'
import { isClosed, itemKey, prKey, type Item, type MappedPr, type Workspace } from '../src/core/model'
export function drawers(openMerge: (p: MappedPr) => void, statusSelector: (i: Item) => HTMLElement) {
  const dialog = el('dialog'),
    body = el('section'),
    close = button('Close', () => dialog.close())
  dialog.append(close, body)
  document.body.append(dialog)
  let origin: HTMLElement | null = null
  dialog.addEventListener('close', () => origin?.focus())
  dialog.onclick = (e) => {
    if (e.target === dialog && e.clientX < dialog.getBoundingClientRect().left) dialog.close()
  }
  function open(card: HTMLElement) {
    if (!dialog.open) {
      origin = card
      dialog.showModal()
    }
    body.replaceChildren()
    dialog.scrollTop = 0
  }
  function section(label: string, text: string | null) {
    if (text) body.append(el('h3', label), el('p', text))
  }
  function workspace(w: Workspace) {
    body.append(
      button('Open ' + w.name, async () =>
        notice(await panelRequest('board.jump', { computer: w.computer, bot: w.bot, workspace: w.id })),
      ),
    )
  }
  function item(i: Item, prs: MappedPr[], trees: Workspace[], card: HTMLElement) {
    open(card)
    body.style.setProperty('--tone', 'var(--' + i.status + ')')
    body.append(
      badge(i.computer, i.bot),
      el('small', i.bot + ' · Item #' + i.number + ' · ' + age(i.updated)),
      el('h2', i.title),
      el('mark', labels[i.status]),
      ...(itemStatusActions && !isClosed(i.status) ? [statusSelector(i)] : []),
    )
    const answer = async () =>
      notice(await panelRequest('board.jump', { computer: i.computer, bot: i.bot, number: i.number }))
    if (i.status === 'needs_you') {
      section('Question', i.question)
      for (const opt of i.options) body.append(el('p', opt, 'option'))
      body.append(button('Answer in Orca', answer))
    }
    section('Waiting on', i.wait)
    section('Description', i.description)
    section('Done means', i.done)
    const report = i.workers.findLast((w) => w.subject || w.body)
    if (report) section('Latest worker report', [report.subject, report.body].filter(Boolean).join('\n'))
    if (i.workers.length) {
      body.append(el('h3', 'Workers'))
      for (const w of i.workers) {
        body.append(el('p', [w.title, w.state].filter(Boolean).join(' · ')))
        const tree = trees.find(
          (t) => t.computer === i.computer && t.bot === i.bot && (w.workspace === t.id || w.workspace === t.name),
        )
        if (tree) workspace(tree)
      }
    }
    const linked = prs.filter((p) => p.items.some((m) => itemKey(m) === itemKey(i)))
    for (const p of linked)
      body.append(button((p.provider === 'azure' ? 'View PR · ' : 'View diff · ') + prKey(p), () => pr(p, card)))
    links(i, linked)
    body.append(button('Open chat in Orca', answer))
    section('Chat', i.chat)
    activity(i)
  }
  function links(i: Item, linked: MappedPr[]) {
    const urls = [...new Set((i.links ?? []).map((l) => l.ref).concat(linked.map((p) => p.url)))].filter((u) =>
      /^https:\/\//i.test(u),
    )
    const refs = (i.links ?? []).filter((l) => !/^https:\/\//i.test(l.ref))
    if (!urls.length && !refs.length) return
    const list = el('ul', '', 'activity')
    for (const url of urls) {
      const row = el('li')
      row.append(externalLink(url, url))
      list.append(row)
    }
    for (const l of refs) list.append(el('li', l.kind + ': ' + l.ref))
    body.append(el('h3', 'Links'), list)
  }
  function activity(i: Item) {
    if (!i.uid) return
    const list = el('ul', '', 'activity'),
      status = el('p', 'Loading activity…')
    body.append(el('h3', 'Recent activity'), status, list)
    const shown = body
    void panelRequest('item.activity', { computer: i.computer, uid: i.uid })
      .then((result) => {
        if (!shown.isConnected || !shown.contains(list)) return
        if (!result.ok) {
          status.textContent = describeFailure(result)
          return
        }
        status.remove()
        if (!result.value.length) list.append(el('li', 'No activity yet.'))
        for (const e of result.value) {
          const row = el('li')
          row.append(el('time', e.kind + ' · ' + age(e.at)), e.text)
          list.append(row)
        }
      })
      .catch((error) => {
        status.textContent = String(error)
      })
  }
  function azurePr(p: MappedPr) {
    const details = p.azure!
    body.append(
      el('small', 'Azure DevOps · ' + prKey(p) + ' · ' + age(p.updated)),
      el('h2', p.title),
      prPill(p),
      external('Open in Azure DevOps', p.url),
    )
    section('Status', stageLabels[details.stage] + (details.author ? ' · by ' + details.author : ''))
    section('Branch', p.head + ' → ' + p.base)
    section(
      'Reviewers',
      details.reviewers.map((r) => r.name + (r.required ? ' (required)' : '') + ' · ' + voteLabel(r.vote)).join('\n') ||
        'No reviewers',
    )
    section(
      'Policies',
      details.policies.map((c) => c.name + ' · ' + c.status + (c.blocking ? '' : ' (optional)')).join('\n') ||
        'No policy evaluations',
    )
    section('Conflicts', p.mergeable === 'CONFLICTING' ? 'This pull request has merge conflicts.' : null)
    section('Merging', 'Merge and approval stay in Azure DevOps in this version.')
  }
  function pr(p: MappedPr, card: HTMLElement) {
    open(card)
    body.style.setProperty('--tone', 'var(--prs)')
    const match = p.items[0] ?? p.workspaces[0]
    if (match) body.append(badge(match.computer, match.bot), el('small', match.bot))
    if (p.azure) azurePr(p)
    else
      body.append(
        el('small', prKey(p) + ' · ' + age(p.updated)),
        el('h2', p.title),
        prPill(p),
        el('p', prStats(p).diff, 'diff-counts'),
        button(
          'Merge',
          () => {
            dialog.close()
            openMerge(p)
          },
          'merge-action',
        ),
        external('Files on GitHub', p.url + '/files'),
        external('Conversation on GitHub', p.url),
      )
    section('Stack', p.behind ? 'Behind ' + p.behind : null)
    if (!p.azure) {
      section('Branch', p.head + ' → ' + p.base)
      section('Closes', p.closes.map(prKey).join(', '))
    }
    if (p.how)
      section(
        'Matched by',
        {
          branch: 'The workspace branch matches this pull request.',
          item: 'An Item names this pull request.',
          issue: 'An Item names an issue this pull request closes.',
        }[p.how],
      )
    section('Items', p.items.map((i) => i.bot + ' #' + i.number + ' · ' + i.title).join('\n'))
    for (const w of p.workspaces) workspace(w)
    if (p.azure) return
    const files = el('div')
    body.append(el('h3', 'Changes'), files)
    void showFiles(files, p)
  }
  return { item, pr }
}
