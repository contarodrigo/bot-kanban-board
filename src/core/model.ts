export interface SourceState {
  status: 'stale' | 'fresh' | 'failed'
  at: number
}
export type Failure = {
  status?: number
  detail?: string
  kind?: 'timeout' | 'network'
  timeoutSeconds?: number
  resetAt?: number
  rateLimited?: boolean
  ok: false
  command: string
  message: string
  next: string
}
export type Source<T> = { ok: true; value: T } | Failure
export const statuses = ['planned', 'needs_you', 'in_progress', 'waiting'] as const
export type Status = (typeof statuses)[number] | 'done' | 'canceled'
export const itemLanes = ['triage', 'waiting', 'needs_you', 'in_progress', 'closed'] as const
export const isClosed = (status: string) => status === 'done' || status === 'canceled'
export const itemLane = (status: Status) => (isClosed(status) ? 'closed' : status === 'planned' ? 'triage' : status)
export interface Bot {
  paused?: boolean
  computer: string
  id: string
  name: string
  warning?: Failure
  home: string | null
}
export interface Workspace {
  computer: string
  id: string
  bot: string
  name: string
  repo: string
  remote: string | null
  path: string | null
  branch: string | null
  home: string | null
}
export interface Worker {
  title: string
  state: string | null
  ref: string | null
  workspace: string | null
  subject: string | null
  body: string | null
}
export interface Item {
  computer: string
  bot: string
  number: number
  title: string
  status: Status
  snoozedUntil?: number
  updated: number
  chat: string | null
  chatId: string | null
  description: string | null
  done: string | null
  question: string | null
  options: string[]
  wait: string | null
  workers: Worker[]
  text: string
  /** Item id for `orca bot item show`. */
  uid?: string
  /** URL and PR links the bot attached to the Item. */
  links?: ItemLink[]
}
export interface ItemLink {
  kind: string
  ref: string
}
export interface ItemEvent {
  id: string
  kind: string
  at: number
  text: string
}
export interface Computer {
  unpaired?: boolean
  key: string
  name: string
  warning?: Failure
  source: Source<{ closed?: Record<string, 'done' | 'canceled'>; bots: Bot[]; items: Item[]; workspaces: Workspace[] }>
}
export interface IssueRef {
  repo: string
  number: number
}
export type AzureStage =
  | 'draft'
  | 'conflict'
  | 'rejected'
  | 'build_failed'
  | 'build'
  | 'waiting_author'
  | 'review'
  | 'approved'
  | 'completed'
  | 'abandoned'
export interface AzureDetails {
  stage: AzureStage
  status: string
  projectId: string | null
  author: string | null
  reviewers: { name: string; vote: number; required: boolean; container: boolean }[]
  policies: { name: string; status: string; blocking: boolean; build: boolean }[]
}
export interface PullRequest {
  /** Missing means GitHub. */
  provider?: 'github' | 'azure'
  azure?: AzureDetails
  repo: string
  number: number
  title: string
  url: string
  crossRepository: boolean
  draft: boolean
  baseSha?: string
  sha?: string
  head: string
  base: string
  updated: string
  additions: number
  deletions: number
  files: number
  mergeable: string
  checks: string | null
  closes: IssueRef[]
  mentions: IssueRef[]
}
export interface MappedPr extends PullRequest {
  behind?: string
  items: Item[]
  workspaces: Workspace[]
  how: 'branch' | 'item' | 'issue' | null
}
export interface FileChange {
  filename: string
  additions: number
  deletions: number
  patch: string | null
  url: string
}
export const botKey = (computer: string, bot: string) => JSON.stringify([computer, bot])
export const itemKey = (item: Pick<Item, 'computer' | 'bot' | 'number'>) =>
  JSON.stringify([item.computer, item.bot, item.number])
export const prKey = (pr: IssueRef) => pr.repo + '#' + pr.number
