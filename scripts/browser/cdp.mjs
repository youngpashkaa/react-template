import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { cleanup, PROFILE_PREFIX } from './cleanup.mjs'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Every browser this process started and has not closed, with its profile. A script that throws, times out or is interrupted before `close()`
// would leave a headless browser (and its GPU process) running for good, and they add up: kill them when the process ends.
const live = new Map()
process.on('exit', () =>
  live.forEach((profile, browser) => {
    browser.kill()
    // The browser may still be writing as it dies: a profile left behind is cleaned by hand (`pnpm browser:cleanup`, docs/agents/rules/local-processes.md).
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    } catch {
      // Left for the cleanup command.
    }
  })
)
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130))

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

// Software rendering (SwiftShader) works anywhere but runs at about 4 frames per second: enough for layout, wrong for
// timing. `gpu` asks for the real graphics stack (Metal on a Mac): use it for frame rates and for anything that animates.
const SOFTWARE = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
const HARDWARE = ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu-rasterization']

/**
 * Opens a headless browser on `url` and returns a handle to drive it over the DevTools protocol. It waits for `waitFor`,
 * a JavaScript expression that becomes truthy, or for `settle` milliseconds. Needs Node 22 or later (global WebSocket).
 */
export const launch = async ({
  url,
  width = 1440,
  height = 900,
  mobile = false,
  dpr = 1,
  reduced = false,
  gpu = false,
  args = [],
  waitFor,
  settle = 3000,
}) => {
  // A script killed without a chance to clean up leaves its browser behind: the next run ends it.
  cleanup({ orphansOnly: true })
  const profile = mkdtempSync(join(tmpdir(), `${PROFILE_PREFIX}${process.pid}-`))
  const browser = spawn(
    findBrowser(),
    [
      '--headless=new',
      '--remote-debugging-port=0',
      '--ignore-certificate-errors',
      `--window-size=${width},${height}`,
      `--user-data-dir=${profile}`,
      ...(gpu ? HARDWARE : SOFTWARE),
      ...args,
      'about:blank',
    ],
    { stdio: 'ignore' }
  )
  live.set(browser, profile)
  browser.once('exit', () => live.delete(browser))
  let port
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100)
    if (existsSync(join(profile, 'DevToolsActivePort')))
      port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]
  }
  if (!port) {
    browser.kill()
    throw new Error('The browser did not open a debugging port.')
  }
  let target
  for (let i = 0; i < 50 && !target; i++) {
    target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page')
    if (!target) await sleep(100)
  }
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve) => (socket.onopen = resolve))

  let nextId = 0
  const pending = new Map()
  const listeners = new Map()
  const logs = []
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) reject(new Error(`${message.error.message} (${message.error.code})`))
      else resolve(message.result)
      return
    }
    for (const callback of listeners.get(message.method) ?? []) callback(message.params)
    if (message.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(message.params.type)) {
      logs.push(`${message.params.type}: ${message.params.args.map((a) => a.value ?? a.description).join(' ')}`)
    }
    if (message.method === 'Runtime.exceptionThrown') {
      logs.push(
        `exception: ${message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text}`
      )
    }
  }
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      pending.set(id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params }))
    })
  const on = (method, callback) => listeners.set(method, [...(listeners.get(method) ?? []), callback])

  const evalJs = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails)
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    return result.result.value
  }
  const waitUntil = async (expression, timeout = 15000) => {
    for (let waited = 0; waited < timeout; waited += 100) {
      if (await evalJs(`Boolean(${expression})`).catch(() => false)) return true
      await sleep(100)
    }
    throw new Error(`Timed out waiting for: ${expression}`)
  }

  await send('Page.enable')
  // A headless page has no focus, and a key press then fires its events but not the browser's own action (PageDown does not scroll).
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile })
  if (reduced)
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })

  const page = {
    send,
    on,
    evalJs,
    logs,
    sleep,
    waitUntil,
    /** The screenshot, as a PNG file if `path` is given. */
    shot: async (path) => {
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      const buffer = Buffer.from(data, 'base64')
      if (path) writeFileSync(path, buffer)
      return buffer
    },
    /** A key press. `virtualKey` is the Windows virtual key code (PageDown 34, Tab 9, ArrowDown 40). */
    key: async (key, code, virtualKey) => {
      for (const type of ['keyDown', 'keyUp'])
        await send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: virtualKey })
    },
    /** One wheel notch of `deltaY` pixels, with trusted input, so smooth-scroll libraries see it as a real wheel. */
    wheel: (x, y, deltaY) => send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY }),
    /** A trusted left click. `modifiers` adds up Alt 1, Ctrl 2, Meta 4, Shift 8. */
    click: async (x, y, modifiers = 0) => {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, modifiers })
      }
    },
    /** Frame times over `ms` milliseconds, from `requestAnimationFrame`: the page's real frame rate, with the cost of rendering. */
    frameStats: async (ms) => {
      const gaps = await evalJs(`new Promise((resolve) => {
        const gaps = []; let last = performance.now(); const start = last
        const tick = (now) => { gaps.push(now - last); last = now; if (now - start < ${ms}) requestAnimationFrame(tick); else resolve(gaps) }
        requestAnimationFrame(tick)
      })`)
      const sorted = [...gaps].sort((a, b) => a - b)
      const at = (share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]
      return {
        frames: gaps.length,
        medianMs: +at(0.5).toFixed(1),
        p95Ms: +at(0.95).toFixed(1),
        maxMs: +sorted.at(-1).toFixed(1),
      }
    },
    /** The graphics renderer the page got: tells software from hardware rendering. */
    renderer: () =>
      evalJs(
        `(() => { const gl = document.createElement('canvas').getContext('webgl2'); const e = gl?.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'no WebGL' })()`
      ),
    /**
     * Fails every request whose URL matches `matches` (a RegExp tested on the full URL, query string included) until
     * `unblock()`. Match the exact URL you mean: a dev server serves a file both as a module (`x.glb?import`) and as a
     * download (`x.glb`), and failing the module takes the whole page down.
     */
    interceptRequests: async (matches) => {
      let failing = true
      const seen = []
      on('Fetch.requestPaused', ({ requestId, request }) => {
        const fail = failing && matches.test(request.url)
        if (matches.test(request.url)) seen.push(`${fail ? 'failed' : 'allowed'} ${request.url}`)
        send(
          fail ? 'Fetch.failRequest' : 'Fetch.continueRequest',
          fail ? { requestId, errorReason: 'Failed' } : { requestId }
        ).catch(() => {})
      })
      await send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] })
      return { seen, unblock: () => void (failing = false) }
    },
    /** Closes the browser, waits for it to exit, and removes its temporary profile. */
    close: async () => {
      socket.close()
      const exited = new Promise((resolve) => browser.once('exit', resolve))
      browser.kill()
      await Promise.race([exited, sleep(3000)])
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    },
  }

  try {
    await send('Page.navigate', { url })
    if (waitFor) await waitUntil(waitFor)
    else await sleep(settle)
  } catch (error) {
    await page.close()
    throw error
  }
  return page
}
