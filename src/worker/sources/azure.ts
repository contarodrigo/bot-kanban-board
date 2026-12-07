import {
  azurePolicies,
  azurePrKey,
  azurePullRequest,
  splitAzureRepo,
  type AzurePolicy,
  type AzurePrRef,
} from '../../core/azure'
import { isToday, type MergedPr } from '../../core/merge'
import type { Failure, PullRequest, Source } from '../../core/model'

export const apiVersion = '7.1'
// Policy evaluations are only published as a preview in 7.1.
export const policyApiVersion = '7.1-preview.1'
export const patSecret = 'azure-devops-pat'

type Fetch = typeof fetch
export class AzureFailure extends Error {
  constructor(
    readonly status: number | undefined,
    message: string,
  ) {
    super(message)
  }
}

const base = (org: string, project: string) =>
  `https://dev.azure.com/${encodeURIComponent(org)}/${encodeURIComponent(project)}/_apis`

/** GET with Basic auth. The PAT stays in the header only; errors name the path, never the token. */
export async function azureGet(pat: string, url: string, fetcher: Fetch = fetch): Promise<unknown> {
  let response: Response
  try {
    response = await fetcher(url, {
      headers: {
        Authorization: 'Basic ' + Buffer.from(':' + pat).toString('base64'),
        Accept: 'application/json',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    })
  } catch (error) {
    throw new AzureFailure(undefined, 'Azure DevOps unreachable: ' + (error instanceof Error ? error.message : 'error'))
  }
  // A rejected PAT answers 203 or a redirect to the sign-in page instead of 401.
  const html = !(response.headers.get('content-type') ?? '').includes('json')
  if (
    response.status === 401 ||
    response.status === 203 ||
    (response.status >= 300 && response.status < 400) ||
    (response.ok && html)
  )
    throw new AzureFailure(401, 'Azure DevOps rejected the PAT.')
  if (!response.ok) throw new AzureFailure(response.status, 'Azure DevOps answered ' + response.status + '.')
  return response.json()
}

export async function readAzurePr(pat: string, ref: AzurePrRef, fetcher: Fetch = fetch) {
  const root = base(ref.org, ref.project)
  const raw = (await azureGet(
    pat,
    `${root}/git/repositories/${encodeURIComponent(ref.name)}/pullrequests/${ref.number}?api-version=${apiVersion}`,
    fetcher,
  )) as Record<string, unknown>
  const projectId = (raw?.repository as { project?: { id?: unknown } } | undefined)?.project?.id
  let policies: AzurePolicy[] = []
  if (typeof projectId === 'string' && raw.status === 'active') {
    const artifact = encodeURIComponent(`vstfs:///CodeReview/CodeReviewId/${projectId}/${ref.number}`)
    policies = await azureGet(
      pat,
      `${root}/policy/evaluations?artifactId=${artifact}&api-version=${policyApiVersion}`,
      fetcher,
    )
      .then(azurePolicies)
      .catch(() => [])
  }
  return azurePullRequest(raw, policies, ref.org)
}

/** Active PRs whose source branch is `branch` in `org/project/repo`. */
export async function branchPrRefs(pat: string, repo: string, branch: string, fetcher: Fetch = fetch) {
  const parts = splitAzureRepo(repo)
  if (!parts) return []
  const url =
    `${base(parts.org, parts.project)}/git/repositories/${encodeURIComponent(parts.name)}/pullrequests` +
    `?searchCriteria.sourceRefName=${encodeURIComponent('refs/heads/' + branch)}&searchCriteria.status=active&$top=10&api-version=${apiVersion}`
  const data = (await azureGet(pat, url, fetcher)) as { value?: { pullRequestId?: unknown }[] }
  return (data.value ?? []).flatMap((row) =>
    typeof row.pullRequestId === 'number' ? [{ ...parts, repo, number: row.pullRequestId }] : [],
  )
}

async function pool<T, R>(rows: T[], limit: number, run: (row: T) => Promise<R>) {
  const results: R[] = []
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, rows.length) }, async () => {
      while (next < rows.length) {
        const index = next++
        results[index] = await run(rows[index]!)
      }
    }),
  )
  return results
}

export interface AzureRead {
  prs: PullRequest[]
  merged: MergedPr[]
  skipped: string[]
}

/** Reads every PR named by Items and every active PR on a bot workspace's Azure branch. */
export async function azure(
  pat: string,
  orgs: string[],
  refs: AzurePrRef[],
  branches: { repo: string; branch: string }[],
  now = new Date(),
  fetcher: Fetch = fetch,
): Promise<Source<AzureRead>> {
  const allowed = (org: string) => !orgs.length || orgs.some((o) => o.toLowerCase() === org.toLowerCase())
  const skipped: string[] = []
  const wanted = new Map<string, AzurePrRef>()
  const add = (ref: AzurePrRef) => {
    if (allowed(ref.org)) wanted.set(azurePrKey(ref).toLowerCase(), ref)
    else skipped.push(azurePrKey(ref) + ' (organization not configured)')
  }
  refs.forEach(add)
  try {
    const unique = [...new Map(branches.map((b) => [(b.repo + ' ' + b.branch).toLowerCase(), b])).values()]
    for (const found of await pool(unique, 4, async (b) =>
      allowed(b.repo.split('/')[0] ?? '') ? branchPrRefs(pat, b.repo, b.branch, fetcher).catch(rethrowAuth) : [],
    ))
      found.forEach(add)
    const prs: PullRequest[] = [],
      merged: MergedPr[] = []
    await pool([...wanted.values()], 4, async (ref) => {
      try {
        const pr = await readAzurePr(pat, ref, fetcher)
        if (pr.azure.status === 'active') prs.push(pr)
        else if (pr.azure.status === 'completed' && isToday(new Date(pr.updated), now))
          merged.push({
            provider: 'azure',
            repo: pr.repo,
            number: pr.number,
            title: pr.title,
            url: pr.url,
            head: pr.head,
            closes: [],
            mentions: [],
            mergedAt: pr.updated,
          })
      } catch (error) {
        rethrowAuth(error)
        skipped.push(azurePrKey(ref) + ' (' + (error instanceof Error ? error.message : String(error)) + ')')
      }
    })
    prs.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))
    return { ok: true, value: { prs, merged, skipped } }
  } catch (error) {
    return azureFailure(error)
  }
}

function rethrowAuth(error: unknown): never[] {
  if (error instanceof AzureFailure && (error.status === 401 || error.status === undefined)) throw error
  return []
}

export function azureFailure(error: unknown): Failure {
  const status = error instanceof AzureFailure ? error.status : undefined
  return {
    ok: false,
    command: 'Azure DevOps REST',
    ...(status ? { status } : {}),
    message: error instanceof Error ? error.message : String(error),
    next:
      status === 401
        ? 'Save a valid PAT (Code: Read) in the Fábrica panel in the right sidebar.'
        : 'Check the connection and refresh.',
  }
}
