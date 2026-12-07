import { describe, expect, it } from 'vitest'
import {
  azurePolicies,
  azurePrRefs,
  azurePullRequest,
  azureRepo,
  azureStage,
  parseAzurePrUrl,
  reviewSummary,
  type AzureStateInput,
} from '../src/core/azure'
import { owners } from '../src/core/map-prs'
import { itemEvents } from '../src/core/normalize'
import type { Item, Workspace } from '../src/core/model'
import { azure, azureGet } from '../src/worker/sources/azure'
import { azureTargets, orgList } from '../src/worker/azure-sync'
import type { Snapshot } from '../src/protocol'

const url = 'https://dev.azure.com/arezzosa/FUTURO_E-COMMERCE/_git/mobilidade-white-label-app/pullrequest/117998'
const repo = 'arezzosa/FUTURO_E-COMMERCE/mobilidade-white-label-app'

describe('Azure DevOps URLs', () => {
  it('parses a pull request URL', () => {
    expect(parseAzurePrUrl(url)).toEqual({
      org: 'arezzosa',
      project: 'FUTURO_E-COMMERCE',
      name: 'mobilidade-white-label-app',
      repo,
      number: 117998,
    })
  })
  it.each([
    [url + '?_a=files', 117998],
    [url + '/', 117998],
    ['https://arezzosa.visualstudio.com/FUTURO_E-COMMERCE/_git/mobilidade-white-label-app/pullrequest/5', 5],
    ['https://user@dev.azure.com/arezzosa/My%20Project/_git/app/pullrequest/7', 7],
  ])('accepts %s', (input, number) => {
    expect(parseAzurePrUrl(input)?.number).toBe(number)
  })
  it('decodes encoded project names', () => {
    expect(parseAzurePrUrl('https://dev.azure.com/org/My%20Project/_git/app/pullrequest/7')?.repo).toBe(
      'org/My Project/app',
    )
  })
  it.each([
    'https://github.com/a/b/pull/1',
    'https://dev.azure.com/arezzosa/FUTURO_E-COMMERCE/_git/app/pullrequests',
    'https://dev.azure.com/arezzosa/FUTURO_E-COMMERCE/_git/app/pullrequest/abc',
    'https://dev.azure.com/arezzosa/_git/app/pullrequest/1',
    'see ' + url,
  ])('rejects %s', (input) => {
    expect(parseAzurePrUrl(input)).toBeNull()
  })
  it('finds every PR in free text once', () => {
    const refs = azurePrRefs(`PR: ${url} · draft (${url}) and https://dev.azure.com/o/p/_git/r/pullrequest/2.`)
    expect(refs.map((r) => r.repo + '#' + r.number)).toEqual([repo + '#117998', 'o/p/r#2'])
  })
  it.each([
    ['https://arezzosa@dev.azure.com/arezzosa/FUTURO_E-COMMERCE/_git/mobilidade-white-label-app', repo],
    ['https://dev.azure.com/arezzosa/FUTURO_E-COMMERCE/_git/mobilidade-white-label-app.git', repo],
    ['git@ssh.dev.azure.com:v3/arezzosa/FUTURO_E-COMMERCE/mobilidade-white-label-app', repo],
    ['https://arezzosa.visualstudio.com/FUTURO_E-COMMERCE/_git/mobilidade-white-label-app', repo],
    ['arezzosa@vs-ssh.visualstudio.com:v3/arezzosa/FUTURO_E-COMMERCE/mobilidade-white-label-app', repo],
    ['git@github.com:a/b.git', null],
  ])('reads the remote %s', (remote, expected) => {
    expect(azureRepo(remote)).toBe(expected)
  })
})

const base: AzureStateInput = { status: 'active', draft: false, mergeStatus: 'succeeded', reviewers: [], policies: [] }
const reviewer = (vote: number, required = false) => ({ name: 'R', vote, required, container: false })
const build = (status: string) => ({ name: 'Build', status, blocking: true, build: true })
const minReviewers = (status: string) => ({ name: 'Minimum reviewers', status, blocking: true, build: false })

describe('Azure DevOps PR state', () => {
  it.each([
    [{ status: 'completed' }, 'completed'],
    [{ status: 'abandoned' }, 'abandoned'],
    [{ draft: true, policies: [build('running')] }, 'draft'],
    [{ mergeStatus: 'conflicts' }, 'conflict'],
    [{ reviewers: [reviewer(-10), reviewer(10)] }, 'rejected'],
    [{ policies: [build('rejected')] }, 'build_failed'],
    [{ policies: [build('queued'), minReviewers('approved')], reviewers: [reviewer(10)] }, 'build'],
    [{ reviewers: [reviewer(-5)] }, 'waiting_author'],
    [{ policies: [build('approved'), minReviewers('queued')] }, 'review'],
    [{ reviewers: [reviewer(0, true), reviewer(10)] }, 'review'],
    [{}, 'review'],
    [{ policies: [build('approved'), minReviewers('approved')], reviewers: [reviewer(10, true)] }, 'approved'],
    [{ reviewers: [reviewer(5)] }, 'approved'],
    [{ policies: [{ ...build('rejected'), blocking: false }], reviewers: [reviewer(10)] }, 'approved'],
  ] as [Partial<AzureStateInput>, string][])('maps %j to %s', (patch, stage) => {
    expect(azureStage({ ...base, ...patch })).toBe(stage)
  })

  it('normalizes the REST payload', () => {
    const policies = azurePolicies({
      value: [
        {
          status: 'running',
          configuration: { isBlocking: true, type: { displayName: 'Build' }, settings: { displayName: 'CI' } },
        },
        {
          status: 'approved',
          configuration: { isBlocking: true, type: { displayName: 'Minimum number of reviewers' } },
        },
      ],
    })
    const pr = azurePullRequest(
      {
        pullRequestId: 117998,
        title: 'Distância sem NaNkm',
        status: 'active',
        isDraft: true,
        mergeStatus: 'succeeded',
        creationDate: '2026-12-07T10:00:00Z',
        sourceRefName: 'refs/heads/fix/checkout-store-distance-nan',
        targetRefName: 'refs/heads/develop/9.7.0',
        lastMergeSourceCommit: { commitId: 'abc' },
        createdBy: { displayName: 'DevBack' },
        repository: { name: 'mobilidade-white-label-app', project: { id: 'p1', name: 'FUTURO_E-COMMERCE' } },
        reviewers: [
          { displayName: 'Ana', vote: 10, isRequired: true },
          { displayName: '[FUTURO]\\Team', vote: 0, isContainer: true },
        ],
      },
      policies,
      'arezzosa',
    )
    expect(pr).toMatchObject({
      provider: 'azure',
      repo,
      number: 117998,
      url,
      draft: true,
      head: 'fix/checkout-store-distance-nan',
      base: 'develop/9.7.0',
      mergeable: 'MERGEABLE',
      checks: 'PENDING',
      azure: { stage: 'draft', author: 'DevBack', projectId: 'p1' },
    })
    expect(pr.azure.reviewers.map((r) => r.name)).toEqual(['Ana'])
    expect(pr.azure.policies.map((p) => [p.name, p.build])).toEqual([
      ['CI', true],
      ['Minimum number of reviewers', false],
    ])
    expect(reviewSummary(pr.azure)).toBe('1 of 1 approved')
    expect(() => azurePullRequest({}, [], 'arezzosa')).toThrow()
  })
})

const item = (text: string, links: Item['links'] = []): Item => ({
  computer: 'local',
  bot: 'DevBack',
  number: 3,
  title: 't',
  status: 'in_progress',
  updated: 0,
  chat: null,
  chatId: null,
  description: null,
  done: null,
  question: null,
  options: [],
  wait: null,
  workers: [],
  text,
  links,
})
describe('Azure DevOps ownership', () => {
  const pr = { provider: 'azure' as const, repo, number: 117998, head: 'fix/x', closes: [], mentions: [] }
  it('maps a PR to the Item that links it', () => {
    const linked = item('', [{ kind: 'url', ref: url }])
    expect(owners(pr, [linked, item('other')], [])).toMatchObject({ how: 'item', items: [linked] })
    expect(owners(pr, [item(url.toUpperCase().replace('HTTPS', 'https'))], []).how).toBe('item')
  })
  it('does not map a GitHub-style mention to an Azure PR', () => {
    expect(owners(pr, [item('mobilidade-white-label-app#117998')], []).how).toBeNull()
  })
  it('maps by workspace branch on the Azure remote', () => {
    const w: Workspace = {
      computer: 'local',
      id: 'w',
      bot: 'DevBack',
      name: 'w',
      repo: 'app',
      remote: repo,
      path: null,
      branch: 'fix/x',
      home: null,
    }
    expect(owners(pr, [], [w]).how).toBe('branch')
  })
  it('collects targets from Items and Azure workspaces', () => {
    const data = {
      computers: [
        {
          key: 'local',
          name: 'This computer',
          source: {
            ok: true,
            value: {
              bots: [],
              items: [item('PR: ' + url)],
              workspaces: [
                { remote: repo, branch: 'fix/x' },
                { remote: repo, branch: 'develop' },
                { remote: 'a/b', branch: 'feat' },
              ],
            },
          },
        },
      ],
    } as unknown as Snapshot
    const targets = azureTargets(data)
    expect(targets.refs.map((r) => r.number)).toEqual([117998])
    expect(targets.branches).toEqual([{ repo, branch: 'fix/x' }])
    expect(orgList(' arezzosa, other ')).toEqual(['arezzosa', 'other'])
  })
})

describe('Item activity', () => {
  it('lists the newest events first with readable text', () => {
    const events = itemEvents({
      events: [
        { id: 'e22', kind: 'status', data: { from: 'planned', to: 'in_progress' }, at: 2 },
        { id: 'e26', kind: 'commented', data: { text: 'PR draft' }, at: 3 },
        { id: 'e25', kind: 'linked', data: { links: ['url:' + url] }, at: 1 },
      ],
    })
    expect(events.map((e) => e.text)).toEqual(['PR draft', 'Status: planned → in_progress', 'Linked url:' + url])
  })
})

type Reply = { status?: number; body?: unknown; type?: string }
function fakeFetch(routes: [RegExp, Reply][], seen: { url: string; auth: string }[] = []) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const target = String(input)
    seen.push({ url: target, auth: String((init?.headers as Record<string, string>).Authorization) })
    const reply = routes.find(([pattern]) => pattern.test(target))?.[1] ?? { status: 404, body: {} }
    return new Response(JSON.stringify(reply.body ?? {}), {
      status: reply.status ?? 200,
      headers: { 'content-type': reply.type ?? 'application/json' },
    })
  }) as typeof fetch
}
const rest = (status: string, extra: object = {}) => ({
  pullRequestId: 117998,
  title: 'PR',
  status,
  isDraft: false,
  mergeStatus: 'succeeded',
  creationDate: '2026-12-07T10:00:00Z',
  closedDate: status === 'completed' ? '2026-12-07T11:00:00Z' : undefined,
  sourceRefName: 'refs/heads/fix/x',
  targetRefName: 'refs/heads/develop',
  repository: { name: 'mobilidade-white-label-app', project: { id: 'p1', name: 'FUTURO_E-COMMERCE' } },
  reviewers: [],
  ...extra,
})

describe('Azure DevOps REST source', () => {
  const ref = parseAzurePrUrl(url)!
  it('reads PRs with Basic auth and api-version 7.1', async () => {
    const seen: { url: string; auth: string }[] = []
    const fetcher = fakeFetch(
      [
        [/pullrequests\/117998\?api-version=7\.1$/, { body: rest('active') }],
        [
          /policy\/evaluations/,
          { body: { value: [{ status: 'queued', configuration: { type: { displayName: 'Build' } } }] } },
        ],
      ],
      seen,
    )
    const result = await azure('secret-pat', ['arezzosa'], [ref], [], new Date('2026-12-07T12:00:00Z'), fetcher)
    expect(result.ok && result.value.prs.map((p) => p.azure?.stage)).toEqual(['build'])
    expect(seen[0]!.auth).toBe('Basic ' + Buffer.from(':secret-pat').toString('base64'))
    expect(seen.every((s) => !s.url.includes('secret-pat'))).toBe(true)
  })
  it('moves completed PRs to merged today and drops abandoned ones', async () => {
    const done = await azure(
      'p',
      [],
      [ref],
      [],
      new Date('2026-12-07T12:00:00Z'),
      fakeFetch([[/pullrequests\/117998/, { body: rest('completed') }]]),
    )
    expect(done.ok && [done.value.prs.length, done.value.merged[0]?.mergedAt]).toEqual([0, '2026-12-07T11:00:00Z'])
    const gone = await azure(
      'p',
      [],
      [ref],
      [],
      new Date(),
      fakeFetch([[/pullrequests\/117998/, { body: rest('abandoned') }]]),
    )
    expect(gone.ok && [gone.value.prs.length, gone.value.merged.length]).toEqual([0, 0])
  })
  it('discovers PRs by workspace branch', async () => {
    const fetcher = fakeFetch([
      [/searchCriteria\.sourceRefName=refs%2Fheads%2Ffix%2Fx/, { body: { value: [{ pullRequestId: 117998 }] } }],
      [/pullrequests\/117998\?/, { body: rest('active') }],
    ])
    const result = await azure('p', [], [], [{ repo, branch: 'fix/x' }], new Date(), fetcher)
    expect(result.ok && result.value.prs.map((p) => p.number)).toEqual([117998])
  })
  it('skips other organizations without sending the PAT', async () => {
    const seen: { url: string; auth: string }[] = []
    const other = parseAzurePrUrl('https://dev.azure.com/other/p/_git/r/pullrequest/1')!
    const result = await azure('p', ['arezzosa'], [other], [], new Date(), fakeFetch([], seen))
    expect(seen).toEqual([])
    expect(result.ok && result.value.skipped).toEqual(['other/p/r#1 (organization not configured)'])
  })
  it('reports a rejected PAT', async () => {
    const result = await azure('bad', [], [ref], [], new Date(), fakeFetch([[/./, { status: 203, type: 'text/html' }]]))
    expect(result).toMatchObject({ ok: false, status: 401, message: 'Azure DevOps rejected the PAT.' })
    await expect(azureGet('bad', 'https://dev.azure.com/x', fakeFetch([[/./, { status: 500 }]]))).rejects.toThrow('500')
  })
  it('keeps going when one PR is missing', async () => {
    const result = await azure('p', [], [ref], [], new Date(), fakeFetch([[/./, { status: 404 }]]))
    expect(result.ok && result.value.skipped[0]).toMatch(/117998 \(Azure DevOps answered 404/)
  })
})
