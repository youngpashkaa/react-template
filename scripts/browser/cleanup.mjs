import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The prefix of every profile directory `launch` creates; the owner's pid follows it, so an orphan can be told from a live run. */
export const PROFILE_PREFIX = 'browser-check-'

/** The pid of the script that started the browser whose profile is `profile` (a directory name or path), or `null` for a profile without one. */
export const ownerOf = (profile) => {
  const match = new RegExp(`${PROFILE_PREFIX}(\\d+)-`).exec(profile)
  return match ? Number(match[1]) : null
}

/** Whether a process with this pid is running. */
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/** The headless browsers of `launch` still running: one entry per process, with the profile it was started on. */
export const runningBrowsers = () => {
  const root = join(tmpdir(), PROFILE_PREFIX)
  const lines = execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split(
    '\n'
  )
  const found = []
  for (const line of lines) {
    const at = line.indexOf(`--user-data-dir=${root}`)
    if (at === -1) continue
    const profile = line.slice(at + '--user-data-dir='.length).split(' ')[0]
    found.push({ pid: Number(line.trim().split(/\s+/)[0]), profile })
  }
  return found
}

/**
 * Ends the headless browsers `launch` started and removes their profiles. With `orphansOnly`, only those whose owner script is gone
 * (a script killed by SIGKILL cannot clean up after itself); otherwise every one, which is what `pnpm browser:cleanup` does.
 * The command takes `--orphans` for the first.
 * Returns how many browser processes and profile directories it removed. Needs `ps`: macOS and Linux.
 */
export const cleanup = ({ orphansOnly = false } = {}) => {
  const stale = (profile) => {
    const owner = ownerOf(profile)
    return !orphansOnly || owner === null || !alive(owner)
  }
  let processes = 0
  for (const { pid, profile } of runningBrowsers()) {
    if (!stale(profile) || pid === process.pid) continue
    try {
      process.kill(pid, 'SIGTERM')
      processes += 1
    } catch {
      // Already gone.
    }
  }
  let profiles = 0
  for (const name of readdirSync(tmpdir())) {
    if (!name.startsWith(PROFILE_PREFIX) || !stale(name)) continue
    const path = join(tmpdir(), name)
    if (!existsSync(path)) continue
    try {
      rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
      profiles += 1
    } catch {
      // A browser that is still shutting down holds files: the next run removes it.
    }
  }
  return { processes, profiles }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { processes, profiles } = cleanup({ orphansOnly: process.argv.includes('--orphans') })
  console.log(`Ended ${processes} headless browser processes and removed ${profiles} profiles.`)
}
