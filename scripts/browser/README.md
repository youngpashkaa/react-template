# Browser checks

Look at visual and interactive work in a real browser: screenshots, scrolling with trusted input, frame rates, failed
requests. These tools drive a headless Chromium-based browser over the DevTools protocol. They have no dependencies and need
Node 22 or later and a Chromium-based browser (Helium, Chrome, Chromium or Edge; set `BROWSER_PATH` for another).

Start the dev server on a fixed port and stop it afterwards, as in [local-processes.md](../../docs/agents/rules/local-processes.md):
`pnpm dev --port 5199 --strictPort`, then `lsof -ti tcp:5199 -sTCP:LISTEN | xargs kill`. Stop it by its port, never by name: the owner's own dev server must stay up. Close every browser you open (`page.close()`), and check that none is left before you finish.

A contact sheet of many frames (`browser:sheet`) and a pixel diff (`browser:diff`) exist in the portfolio repository, where animation is checked frame by frame; copy `sheet.mjs`, `diff.mjs` and `png.mjs` from there when a project needs them.

## Which tool

| Need                                                    | Use                                                                              |
| ------------------------------------------------------- | -------------------------------------------------------------------------------- |
| One screenshot, a value from the page, or a frame rate  | `pnpm browser:shot <url> [--out f.png] [--eval "<js>"] [--frames 3000] [--gpu]`  |
| Scrolling, keys, clicks, failed requests, anything else | write a short script on `launch()` from `cdp.mjs` (below)                         |

`pnpm browser:shot` takes `--width`, `--height`, `--dpr`, `--mobile`, `--reduced` (prefers-reduced-motion), `--wait "<js>"`
(wait until the expression is truthy; use it instead of a fixed sleep) and `--settle <ms>`.

## Software or hardware rendering

- Software (the default) works anywhere and runs at about 4 frames per second. Use it for layout and still images.
- `--gpu` (`gpu: true`) asks for the real graphics stack (Metal on a Mac). Use it for frame rates and for anything that
  moves. `page.renderer()` names the renderer you got, so you can say which one a measurement came from.

## A script

```js
import { launch } from './scripts/browser/cdp.mjs'

const page = await launch({ url: 'https://localhost:5199/', gpu: true, waitFor: 'document.querySelector("#root > *")' })
for (let i = 0; i < 12; i++) await page.wheel(500, 400, 120) // trusted wheel input
await page.sleep(1500)
await page.shot('/tmp/frame.png')
console.log(await page.frameStats(2000), await page.renderer(), page.logs)
await page.close()
```

The handle has `evalJs`, `waitUntil`, `shot`, `key`, `wheel`, `click(x, y, modifiers)`, `frameStats(ms)`, `renderer()`,
`interceptRequests(regex)`, `send` (any DevTools command), `on` (a DevTools event), `logs` (console errors, warnings and
exceptions) and `close`.

## Pitfalls

- Fail a request by its full URL. A dev server serves some files twice (`x.glb?import` as a module, `x.glb` as a download): a
  pattern that matches both takes the whole page down. `interceptRequests(/\/device\.glb$/)` fails only the download.
- Input reaches the page on its next frame: at software rendering (4 to 10 frames per second) a wheel notch, a click or a key press shows its effect after a second, not at once. Wait with `page.sleep(1500)` or `waitUntil` before reading the result.
- Smooth-scroll libraries ignore synthetic events: use `page.wheel`, `page.click` and `page.key`, which are trusted input.
  A synthetic `click` on an anchor still follows its `href`.
- Take the few frames that answer the question. A screenshot is expensive for the agent to read.
- Run `pnpm browser:cleanup` before a frame-rate measurement, and take it on a quiet machine: leftover browsers hold the GPU and make a healthy build look slow.
- Say what you did not check: a real phone, another GPU, a physical display. Headless output on this machine is not that.
