import { execFile } from 'node:child_process'

export const keychainService = 'azure-devops-pat'
type Exec = (
  file: string,
  args: string[],
  options: { timeout: number },
  callback: (error: Error | null, stdout: string) => void,
) => unknown

/**
 * Reads the Azure DevOps PAT from the macOS login Keychain (generic password, service
 * `azure-devops-pat`) without a shell. Null on other platforms, when the item is missing or when
 * access is denied. The value only lives in memory; callers must never log or store it.
 */
export function keychainReader(
  exec: Exec = execFile as unknown as Exec,
  platform = process.platform,
  ttl = 10 * 60_000,
) {
  let cached: { value: string | null; at: number } | undefined
  return async function read(): Promise<string | null> {
    if (platform !== 'darwin') return null
    // Only a found token is cached, so a newly created Keychain item is picked up on the next read.
    if (cached?.value && Date.now() - cached.at < ttl) return cached.value
    const value = await new Promise<string | null>((resolve) => {
      try {
        exec('security', ['find-generic-password', '-s', keychainService, '-w'], { timeout: 5000 }, (error, stdout) => {
          const token = String(stdout ?? '').trim()
          resolve(error || !token ? null : token)
        })
      } catch {
        resolve(null)
      }
    })
    cached = { value, at: Date.now() }
    return value
  }
}
