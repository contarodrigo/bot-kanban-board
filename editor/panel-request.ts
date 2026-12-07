import { backoffDelay } from '../src/core/backoff'
import type { PluginRequestArgs, PluginRequests } from 'orca'
import { workerRejectionCodes, type PanelRejection } from '../src/protocol'
import { notice } from './dom'

const history: { method: string; time: number }[] = []
const capacity = 256
let cursor = 0
function record(method: string) {
  history[cursor] = { method, time: Date.now() }
  cursor = (cursor + 1) % capacity
}
export function recentCalls() {
  const since = Date.now() - 10_000
  return history
    .slice(cursor)
    .concat(history.slice(0, cursor))
    .filter((call) => call.time >= since)
    .map((call) => call.method)
}

let lastReload = -Infinity
function reloadAfterRefusal() {
  const key = 'fabrica-kanban.last-refusal-reload'
  const now = Date.now()
  if (now - lastReload < 30_000) return false
  try {
    if (now - Number(sessionStorage.getItem(key)) < 30_000) return false
    sessionStorage.setItem(key, String(now))
  } catch {
    // Some editor frames deny session storage. The in-memory guard still covers this frame.
  }
  lastReload = now
  try {
    location.reload()
  } catch {
    return false
  }
  notice('Plugin updated, reloading…')
  return true
}

export class PanelError extends Error {
  constructor(
    readonly rejection: PanelRejection,
    reloading: boolean,
  ) {
    super(
      reloading
        ? 'Plugin updated, reloading…'
        : [rejection.name, rejection.code, rejection.message].filter(Boolean).join(' · '),
    )
  }
}

export async function panelRequest<K extends keyof PluginRequests>(method: K, ...args: PluginRequestArgs<K>) {
  for (let attempt = 1; ; attempt++) {
    record(method)
    try {
      return await orca.plugin.request(method, ...args)
    } catch (err) {
      const raw = (err ?? {}) as Partial<Error> & { code?: string; retryable?: boolean }
      if (
        raw.code === 'rate_limited' ||
        (!workerRejectionCodes.has(raw.code ?? '') && /too many requests/i.test(raw.message ?? String(err)))
      ) {
        const delay = backoffDelay(attempt, 1000, 30000)
        await new Promise((resolve) => setTimeout(resolve, delay * (0.75 + Math.random() * 0.25)))
        continue
      }
      const rejection: PanelRejection = {
        method,
        name: raw.name ?? null,
        code: raw.code ?? (err === 'timeout' ? 'timeout' : null),
        message: raw.message ?? String(err),
        retryable: raw.retryable ?? null,
        stack: raw.stack ?? null,
        calls: recentCalls(),
      }
      try {
        record('panel.failure')
        void orca.plugin.request('panel.failure', rejection).catch(() => {})
      } catch {
        // The host bridge may already be gone.
      }
      const refused = rejection.code !== 'timeout' && !workerRejectionCodes.has(rejection.code ?? '')
      throw new PanelError(rejection, refused && reloadAfterRefusal())
    }
  }
}
