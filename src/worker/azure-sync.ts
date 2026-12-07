import type { OrcaWorkerApi } from 'orca/worker'
import type { AzureConfigState, Snapshot } from '../protocol'
import { azurePrRefs, azureRepo } from '../core/azure'
import { mergedToday } from '../core/merge'
import { prKey, type PullRequest } from '../core/model'
import { azure } from './sources/azure'
import { dedupe } from './dedupe'
import { keychainReader } from './keychain'

export const orgList = (value: unknown) =>
  String(value ?? '')
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)

/** What the board needs from Azure DevOps: PR links in Items and bot workspaces on Azure remotes. */
export function azureTargets(data: Snapshot) {
  const sources = data.computers.flatMap((c) => (c.source.ok ? [c.source.value] : []))
  const text = sources
    .flatMap((s) => s.items)
    .map((i) => [i.text, ...(i.links ?? []).map((l) => l.ref)].join(' '))
    .join('\n')
  const branches = sources
    .flatMap((s) => s.workspaces)
    .flatMap((w) => {
      const repo = w.remote && (w.remote.split('/').length === 3 ? w.remote : azureRepo(w.remote))
      return repo && w.branch && !/^(main|master|develop)$/i.test(w.branch) ? [{ repo, branch: w.branch }] : []
    })
  return { refs: azurePrRefs(text), branches }
}

export function azureSync(
  orca: OrcaWorkerApi,
  data: Snapshot,
  settings: () => Record<string, unknown>,
  publish: () => void,
  log: (error: unknown) => void,
  keychain: () => Promise<string | null> = keychainReader(),
) {
  let rows: PullRequest[] = []
  let merged: Snapshot['merged'] = []
  let lastStatus = 'Not configured'
  let lastTargets = ''
  const targetKey = (t: ReturnType<typeof azureTargets>) =>
    JSON.stringify([
      t.refs.map((r) => r.repo + '#' + r.number).sort(),
      t.branches.map((b) => b.repo + ' ' + b.branch).sort(),
    ])
  /** The macOS Keychain is the only PAT source. Kept in memory only. */
  async function token(): Promise<{ value: string | null; source: AzureConfigState['source'] }> {
    const value = await keychain().catch(() => null)
    return value ? { value, source: 'keychain' } : { value: null, source: 'none' }
  }

  function apply(prs: PullRequest[], done: Snapshot['merged']) {
    const before = data.prs.length
    const github = data.prs.filter((p) => p.provider !== 'azure')
    rows = prs
    merged = done
    data.prs = [...github, ...prs]
    data.total = Math.max(0, data.total - (before - github.length) + prs.length)
    data.merged = mergedToday([...data.merged.filter((p) => p.provider !== 'azure'), ...done])
  }

  function refresh() {
    return dedupe('refresh-azure', async () => {
      const { value: pat } = await token()
      if (!pat) {
        if (rows.length || merged.length || data.sources.azure) {
          apply([], [])
          delete data.sources.azure
          data.azureError = null
          publish()
        }
        lastStatus = 'Not configured'
        return
      }
      const targets = azureTargets(data),
        { refs, branches } = targets
      lastTargets = targetKey(targets)
      if (!refs.length && !branches.length && !rows.length) {
        data.sources.azure = { status: 'fresh', at: Date.now() }
        data.azureError = null
        lastStatus = 'Connected · no Azure DevOps PR linked yet'
        publish()
        return
      }
      const result = await azure(pat, orgList(settings().azureOrg), refs, branches)
      if (result.ok) {
        apply(result.value.prs, result.value.merged)
        data.sources.azure = { status: 'fresh', at: Date.now() }
        data.azureError = null
        lastStatus =
          'Connected · ' +
          result.value.prs.length +
          ' open PR' +
          (result.value.prs.length === 1 ? '' : 's') +
          (result.value.skipped.length ? ' · skipped ' + result.value.skipped.join(', ') : '')
        if (result.value.skipped.length) orca.log('Azure DevOps skipped ' + result.value.skipped.join(', '))
      } else {
        data.sources.azure = { status: 'failed', at: data.sources.azure?.at ?? 0 }
        data.azureError = result
        lastStatus = result.message
        orca.log('Azure DevOps read failed: ' + result.message)
      }
      publish()
    }).catch(log)
  }

  /** Re-applies the Azure rows after a GitHub refresh replaced `data.prs`. */
  function merge() {
    const github = data.prs.filter((p) => p.provider !== 'azure' && !rows.some((r) => prKey(r) === prKey(p)))
    data.prs = [...github, ...rows]
    data.total = data.total + rows.length
    data.merged = mergedToday([...data.merged.filter((p) => p.provider !== 'azure'), ...merged])
  }

  async function config(): Promise<AzureConfigState> {
    const { source } = await token()
    return { configured: source !== 'none', source, orgs: orgList(settings().azureOrg), status: lastStatus }
  }

  orca.panels.handle('azure.config.get', async () => {
    const before = (await token()).source
    if (before !== 'none' && !data.sources.azure) await refresh()
    return config()
  })
  /** After an Item read: reads again only when Items name new PRs or branches. */
  function itemsChanged() {
    if (targetKey(azureTargets(data)) !== lastTargets) void refresh()
  }
  return { refresh, merge, itemsChanged }
}
