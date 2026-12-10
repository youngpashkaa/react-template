import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const PROFILE_PREFIX = 'browser-check-'

const CANDIDATES = [
  process.env.BROWSER_PATH,
  '/Applications/Helium.app/Contents/MacOS/Helium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
]

/** A Chromium-based browser on this machine: `BROWSER_PATH` first, then the usual places. */
const findBrowser = () => {
  const found = CANDIDATES.find((path) => path && existsSync(path))
  if (!found) throw new Error('No Chromium-based browser found. Set BROWSER_PATH to its executable.')
  return found
}

/** The browser may still be writing while it shuts down, so removal retries before it gives up. */
const removeProfile = (path) => rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })

/** The pid of the script that started the browser whose profile is `profile` (a directory name or path), or `null` for a profile without one. */
const ownerOf = (profile) => {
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

/** The headless browsers started here that are still running: one entry per process, with the profile it was started on. */
const runningBrowsers = () => {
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
 * Ends the headless browsers `startBrowser` started and removes their profiles. With `orphansOnly`, only those whose owner script is gone
 * (a script killed by SIGKILL cannot clean up after itself); otherwise every one, which is what `pnpm browser:cleanup` does.
 * Returns how many browser processes and profile directories it removed. Needs `ps`: macOS and Linux.
 */
export const endBrowsers = ({ orphansOnly = false } = {}) => {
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
      removeProfile(path)
      profiles += 1
    } catch {
      // A browser that is still shutting down holds files: the next run removes it.
    }
  }
  return { processes, profiles }
}

// Every browser this process started and has not closed, with its profile. A script that throws, times out or is interrupted before `close()`
// would leave a headless browser (and its GPU process) running for good, and they add up: kill them when the process ends.
const live = new Map()
let guarding = false
const guardAgainstLeaks = () => {
  if (guarding) return
  guarding = true
  process.on('exit', () =>
    live.forEach((profile, browser) => {
      browser.kill()
      try {
        removeProfile(profile)
      } catch {
        // Left for the cleanup command.
      }
    })
  )
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130))
}

/**
 * Starts a headless browser on a temporary profile and waits until it listens for the DevTools protocol. `args` are extra browser
 * flags. Returns the debugging `port` and `close()`, which ends the browser and removes the profile. The browser is also ended when
 * this process exits or is interrupted, and orphans of earlier scripts that were killed outright are ended first.
 */
export const startBrowser = async ({ args = [] } = {}) => {
  const executable = findBrowser()
  endBrowsers({ orphansOnly: true })
  guardAgainstLeaks()
  const profile = mkdtempSync(join(tmpdir(), `${PROFILE_PREFIX}${process.pid}-`))
  const browser = spawn(
    executable,
    ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...args, 'about:blank'],
    { stdio: 'ignore' }
  )
  live.set(browser, profile)
  browser.once('exit', () => live.delete(browser))

  const close = async () => {
    const exited = new Promise((resolve) => browser.once('exit', resolve))
    browser.kill()
    await Promise.race([exited, sleep(3000)])
    removeProfile(profile)
  }

  let port
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100)
    if (existsSync(join(profile, 'DevToolsActivePort')))
      port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]
  }
  if (!port) {
    await close()
    throw new Error('The browser did not open a debugging port.')
  }
  return { port, close }
}
