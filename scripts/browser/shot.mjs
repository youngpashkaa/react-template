// Opens a page in a headless browser, optionally runs some JavaScript in it, and saves a screenshot.
// `pnpm browser:shot <url> [--out file.png] [--width 1440] [--height 900] [--dpr 1] [--mobile] [--reduced] [--gpu]
//   [--wait "<js expression>"] [--settle 3000] [--eval "<js>"] [--frames 3000]`
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { launch } from './cdp.mjs'
import { parseArgs } from './args.mjs'

const { options, positional } = parseArgs(process.argv.slice(2), { flags: ['mobile', 'reduced', 'gpu'] })
if (!positional[0]) {
  console.error(
    'usage: pnpm browser:shot <url> [--out file.png] [--width N] [--height N] [--dpr N] [--mobile] [--reduced] [--gpu]\n         [--wait "<js>"] [--settle ms] [--eval "<js>"] [--frames ms]'
  )
  process.exit(2)
}

const page = await launch({
  url: positional[0],
  width: Number(options.width ?? 1440),
  height: Number(options.height ?? 900),
  dpr: Number(options.dpr ?? 1),
  mobile: Boolean(options.mobile),
  reduced: Boolean(options.reduced),
  gpu: Boolean(options.gpu),
  waitFor: options.wait,
  settle: Number(options.settle ?? 3000),
})
try {
  if (options.eval) console.log('eval:', JSON.stringify(await page.evalJs(options.eval)))
  if (options.frames)
    console.log(
      'frames:',
      JSON.stringify(await page.frameStats(Number(options.frames))),
      '| renderer:',
      await page.renderer()
    )
  const out = options.out ?? join(tmpdir(), 'shot.png')
  await page.shot(out)
  console.log('saved', out)
  if (page.logs.length) console.log('console:', page.logs.join('\n         '))
} finally {
  await page.close()
}
