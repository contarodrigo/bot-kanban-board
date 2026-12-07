export type Preferences = Record<string, import('orca').JsonValue>
import type { Changes } from './core/snapshot-diff'
import type { MergedPr, MergeMethod, RepositoryFacts } from './core/merge'
export interface AzureConfigState {
  configured: boolean
  /** Where the PAT comes from; never the value. */
  source: 'panel' | 'keychain' | 'none'
  orgs: string[]
  protection: 'os-keyring' | 'unavailable' | 'unknown'
  status: string
}
export interface MoveRequest {
  computer: string
  bot: string
  number: number
  target: 'planned' | 'waiting' | 'needs_you' | 'in_progress' | 'done' | 'canceled'
  reason?: string
}
export interface BotMessage {
  computer: string
  botName: string
  subject: string
  body: string
}
export interface MergeInput {
  bulk?: boolean
  prOnly?: boolean
  repo: string
  number: number
  updated: string
  sha: string
  method: MergeMethod
}
export interface Progress {
  key: string
  step: 'ready' | 'merge'
  state: 'running' | 'done' | 'failed'
  failure?: Failure
}
import type { Computer, Failure, ItemEvent, PullRequest, Source, SourceState } from './core/model'
import type { Bell } from './core/bells'
import type { SyncMetadata } from './core/pr-sync'
export interface Snapshot extends SyncMetadata {
  sources: { orca: SourceState; github: SourceState; azure?: SourceState }
  /** Last Azure DevOps read failure; null when fine or not configured. */
  azureError?: Failure | null
  bells?: Bell[]
  notificationsOff?: boolean
  demo?: boolean
  computers: Computer[]
  prs: PullRequest[]
  repos: Record<string, Source<RepositoryFacts>>
  merged: MergedPr[]
  banner: string | null
  total: number
  itemsAt: number
  prsAt: number
  error: Failure | null
  running?: string[]
  focus: boolean
}
// Orca maps uncoded exceptions from our worker handlers to action_failed.
export const workerRejectionCodes: ReadonlySet<string> = new Set(['action_failed'])
export type PanelRejection = {
  method: string
  name: string | null
  code: string | null
  message: string
  retryable: boolean | null
  stack: string | null
  calls: string[]
}
export type Version = { epoch: string; revision: number }
export type BoardReply = Version & { preferences?: Preferences } & (
    | { kind: 'full'; snapshot: Snapshot }
    | { kind: 'diff'; changes: Changes }
  )
export type BoardPush = Version & { baseRevision: number } & ({ changes: Changes } | { resync: true })
export const responseBudget = 900 * 1024
export const pushBudget = 200 * 1024
export type FrameTraffic = { storageReads: number; storageWrites: number; bytes: number }
type TrafficReport = { frameTraffic?: FrameTraffic }
export type Chunk = { index: number; count: number; data: string }
declare module 'orca' {
  interface PluginRequests {
    'panel.failure': { input: PanelRejection; output: null }
    'storage.failure': { input: { key: string; valueBytes: number; error: string }; output: null }
    'bot.tell': { input: BotMessage; output: boolean }
    'item.move': { input: MoveRequest; output: boolean }
    'board.visibility': { input: TrafficReport & { visible: boolean }; output: null }
    'board.get': {
      input: TrafficReport & Partial<Version> & { index?: number; fresh?: boolean; visible?: boolean }
      output: Chunk | BoardReply
    }
    'pr.read': {
      input: { repo: string; number: number; prOnly?: boolean }
      output: Source<
        | { merged: false; closed: true }
        | { merged: true; closed?: false }
        | { merged: false; closed?: false; pr: PullRequest & { behind?: string }; facts: Source<RepositoryFacts> }
      >
    }
    'board.refresh': { input: undefined; output: null }
    'avatars.get': {
      input: TrafficReport & { keys: string[] }
      output: { avatars: Record<string, string>; remaining: string[] }
    }
    'bell.set': { input: { bell: Bell; on: boolean }; output: null }
    'pr.close': { input: { repo: string; number: number }; output: Source<null> }
    'pr.merge': { input: MergeInput; output: Source<null> }
    'pr.files': {
      input: { key: string; updated: string; offset: number }
      output: Source<{ data: string; end: boolean }>
    }
    'item.activity': {
      input: { computer: string; uid: string }
      output: Source<ItemEvent[]>
    }
    'azure.config.get': { input: undefined; output: AzureConfigState }
    'azure.pat.set': { input: { pat: string }; output: AzureConfigState }
    'azure.pat.delete': { input: undefined; output: AzureConfigState }
    'board.open': { input: undefined; output: { ok: boolean; message: string } }
    'board.jump': { input: { computer: string; bot: string; number?: number; workspace?: string }; output: string }
  }
  interface PluginPanelEvents {
    'board.changed': BoardPush
    'merge.progress': Progress
    'board.focus': null
  }
}
