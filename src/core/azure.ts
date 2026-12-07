import type { AzureDetails, AzureStage, PullRequest } from './model'

/** One Azure DevOps pull request named by its web URL. `repo` is `org/project/repo`. */
export interface AzurePrRef {
  org: string
  project: string
  name: string
  repo: string
  number: number
}

const segment = String.raw`[^/\s?#"'<>()\]]+`
const prPattern = new RegExp(
  String.raw`https?://(?:[^/@\s]+@)?(?:dev\.azure\.com/(${segment})|(${segment})\.visualstudio\.com)/(${segment})/_git/(${segment})/pullrequest/(\d+)`,
  'gi',
)

function decode(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export const azureRepoKey = (org: string, project: string, name: string) => [org, project, name].map(decode).join('/')

function toRef(match: RegExpMatchArray): AzurePrRef | null {
  const org = decode(match[1] ?? match[2] ?? ''),
    project = decode(match[3] ?? ''),
    name = decode(match[4] ?? ''),
    number = Number(match[5])
  if (!org || !project || !name || !Number.isSafeInteger(number) || number <= 0) return null
  return { org, project, name, repo: azureRepoKey(org, project, name), number }
}

/** Parses `https://dev.azure.com/<org>/<project>/_git/<repo>/pullrequest/<id>` (or the legacy
 *  `<org>.visualstudio.com` host). Returns null for anything else. */
export function parseAzurePrUrl(url: string): AzurePrRef | null {
  const match = new RegExp(prPattern.source, 'i').exec(url.trim())
  return match && match.index === 0 ? toRef(match) : null
}

/** Every Azure DevOps pull request URL in free text, without duplicates. */
export function azurePrRefs(text: string): AzurePrRef[] {
  const seen = new Map<string, AzurePrRef>()
  for (const match of text.matchAll(prPattern)) {
    const ref = toRef(match)
    if (ref) seen.set(azurePrKey(ref).toLowerCase(), ref)
  }
  return [...seen.values()]
}

export const azurePrKey = (ref: Pick<AzurePrRef, 'repo' | 'number'>) => ref.repo + '#' + ref.number

export const azurePrUrl = (ref: Pick<AzurePrRef, 'org' | 'project' | 'name' | 'number'>) =>
  `https://dev.azure.com/${encodeURIComponent(ref.org)}/${encodeURIComponent(ref.project)}/_git/${encodeURIComponent(
    ref.name,
  )}/pullrequest/${ref.number}`

/** `org/project/repo` from an Azure DevOps git remote (HTTPS or SSH), or null. */
export function azureRepo(remote: string): string | null {
  const url = remote.trim()
  const https =
    /^https:\/\/(?:[^/@\s]+@)?dev\.azure\.com\/([^/\s]+)\/([^/\s]+)\/_git\/([^/\s?#]+?)(?:\.git)?\/?$/i.exec(url) ??
    /^https:\/\/(?:[^/@\s]+@)?([^/.\s]+)\.visualstudio\.com\/(?:DefaultCollection\/)?([^/\s]+)\/_git\/([^/\s?#]+?)(?:\.git)?\/?$/i.exec(
      url,
    )
  const ssh =
    /^(?:ssh:\/\/)?[^@\s]+@(?:ssh\.dev\.azure\.com|vs-ssh\.visualstudio\.com):(?:\d+\/)?v3\/([^/\s]+)\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(
      url,
    )
  const match = https ?? ssh
  return match ? azureRepoKey(match[1]!, match[2]!, match[3]!) : null
}

export function splitAzureRepo(repo: string) {
  const [org, project, name] = repo.split('/')
  return org && project && name ? { org, project, name } : null
}

export const isAzure = (pr: Pick<PullRequest, 'provider'>) => pr.provider === 'azure'

/** Vote values from the Azure DevOps REST API. */
export const votes = { approved: 10, suggestions: 5, none: 0, waiting: -5, rejected: -10 } as const

export interface AzureReviewer {
  name: string
  vote: number
  required: boolean
  container: boolean
}
export interface AzurePolicy {
  name: string
  status: string
  blocking: boolean
  build: boolean
}
export interface AzureStateInput {
  status: string
  draft: boolean
  mergeStatus: string | null
  reviewers: AzureReviewer[]
  policies: AzurePolicy[]
}

const pendingPolicy = (status: string) => status === 'queued' || status === 'running'
const failedPolicy = (status: string) => status === 'rejected' || status === 'broken'

/** One badge for the card, most urgent first. */
export function azureStage(pr: AzureStateInput): AzureStage {
  if (pr.status === 'completed') return 'completed'
  if (pr.status === 'abandoned') return 'abandoned'
  if (pr.draft) return 'draft'
  if (pr.mergeStatus === 'conflicts') return 'conflict'
  const people = pr.reviewers.filter((r) => !r.container)
  if (pr.reviewers.some((r) => r.vote === votes.rejected)) return 'rejected'
  const blocking = pr.policies.filter((p) => p.blocking)
  if (blocking.some((p) => p.build && failedPolicy(p.status))) return 'build_failed'
  if (blocking.some((p) => p.build && pendingPolicy(p.status))) return 'build'
  if (pr.reviewers.some((r) => r.vote === votes.waiting)) return 'waiting_author'
  const reviewPolicies = blocking.filter((p) => !p.build)
  const policiesApproved = reviewPolicies.every((p) => p.status === 'approved' || p.status === 'notApplicable')
  const requiredApproved = pr.reviewers.filter((r) => r.required).every((r) => r.vote >= votes.suggestions)
  const anyApproval = people.some((r) => r.vote >= votes.suggestions)
  if (blocking.some((p) => !p.build && failedPolicy(p.status))) return 'review'
  if (policiesApproved && requiredApproved && (anyApproval || reviewPolicies.length > 0)) return 'approved'
  return 'review'
}

export const stageLabels: Record<AzureStage, string> = {
  draft: 'Draft',
  conflict: 'Conflict',
  rejected: 'Rejected',
  build_failed: 'Build failed',
  build: 'Waiting for build',
  waiting_author: 'Waiting for author',
  review: 'Waiting for review',
  approved: 'Approved',
  completed: 'Completed',
  abandoned: 'Abandoned',
}

function checks(policies: AzurePolicy[]) {
  const builds = policies.filter((p) => p.build)
  if (!builds.length) return null
  if (builds.some((p) => failedPolicy(p.status))) return 'FAILURE'
  if (builds.some((p) => pendingPolicy(p.status))) return 'PENDING'
  return 'SUCCESS'
}

const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const text = (v: unknown) => (typeof v === 'string' ? v : null)
const list = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : [])
const branch = (ref: string | null) => (ref ?? '').replace(/^refs\/heads\//, '')

export function azureReviewers(raw: unknown): AzureReviewer[] {
  return list(raw).map((value) => {
    const r = rec(value)
    return {
      name: text(r.displayName) ?? text(r.uniqueName) ?? 'Reviewer',
      vote: typeof r.vote === 'number' ? r.vote : 0,
      required: r.isRequired === true,
      container: r.isContainer === true,
    }
  })
}

/** Policy evaluations from `_apis/policy/evaluations`. */
export function azurePolicies(raw: unknown): AzurePolicy[] {
  return list(rec(raw).value).map((value) => {
    const e = rec(value),
      configuration = rec(e.configuration),
      type = rec(configuration.type),
      settings = rec(configuration.settings)
    const typeName = text(type.displayName) ?? 'Policy'
    return {
      name: text(settings.displayName) ?? typeName,
      status: text(e.status) ?? 'queued',
      blocking: configuration.isBlocking !== false,
      build: /build/i.test(typeName),
    }
  })
}

/** Normalizes `_apis/git/repositories/{repo}/pullrequests/{id}` into the board's shape. */
export function azurePullRequest(
  raw: unknown,
  policies: AzurePolicy[],
  org: string,
): PullRequest & { azure: AzureDetails } {
  const p = rec(raw),
    repository = rec(p.repository),
    project = rec(repository.project)
  const number = p.pullRequestId
  const name = text(repository.name),
    projectName = text(project.name)
  if (typeof number !== 'number' || !name || !projectName || typeof p.title !== 'string')
    throw Error('Unexpected Azure DevOps pull request')
  const ref = { org, project: projectName, name, number }
  const status = text(p.status) ?? 'active'
  const reviewers = azureReviewers(p.reviewers)
  const mergeStatus = text(p.mergeStatus)
  const input = { status, draft: p.isDraft === true, mergeStatus, reviewers, policies }
  const created = text(p.creationDate) ?? new Date(0).toISOString()
  return {
    provider: 'azure',
    repo: azureRepoKey(org, projectName, name),
    number,
    title: p.title,
    url: azurePrUrl(ref),
    crossRepository: rec(p.forkSource).repository !== undefined,
    draft: input.draft,
    sha: text(rec(p.lastMergeSourceCommit).commitId) ?? undefined,
    head: branch(text(p.sourceRefName)),
    base: branch(text(p.targetRefName)),
    updated: text(p.closedDate) ?? created,
    additions: 0,
    deletions: 0,
    files: 0,
    mergeable: mergeStatus === 'conflicts' ? 'CONFLICTING' : mergeStatus === 'succeeded' ? 'MERGEABLE' : 'UNKNOWN',
    checks: checks(policies),
    closes: [],
    mentions: [],
    azure: {
      stage: azureStage(input),
      status,
      projectId: text(project.id),
      author: text(rec(p.createdBy).displayName),
      reviewers: reviewers.filter((r) => !r.container || r.vote !== 0),
      policies,
    },
  }
}

/** `2 of 3 approved · 1 waiting` for the card. */
export function reviewSummary(details: Pick<AzureDetails, 'reviewers'>) {
  const people = details.reviewers.filter((r) => !r.container)
  if (!people.length) return 'No reviewers'
  const approved = people.filter((r) => r.vote >= votes.suggestions).length
  return approved + ' of ' + people.length + ' approved'
}

export const voteLabel = (vote: number) =>
  vote === votes.approved
    ? 'Approved'
    : vote === votes.suggestions
      ? 'Approved with suggestions'
      : vote === votes.waiting
        ? 'Waiting for author'
        : vote === votes.rejected
          ? 'Rejected'
          : 'No vote'
