import { endBrowsers } from './session.mjs'

const { processes, profiles } = endBrowsers({ orphansOnly: process.argv.includes('--orphans') })
console.log(`Ended ${processes} headless browser processes and removed ${profiles} profiles.`)
