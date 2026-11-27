---
paths:
  - 'scripts/browser/**'
---

# Local processes: dev servers, headless browsers, worktrees

Whatever an agent starts, the agent stops: a dev server on its own port, a headless browser, a worktree. The owner's processes keep running untouched. Leftovers lag the owner's machine: one session left 35 headless browsers and 43 profiles behind, and every measurement taken meanwhile was wrong.

## Dev servers

- The owner's `pnpm dev` (port 5173) stays the owner's. Checks run against a server of your own.
- Start yours on a port that nothing listens on: `lsof -ti tcp:5199 -sTCP:LISTEN` prints nothing, then `pnpm dev --port 5199 --strictPort`. If it prints a pid, take the next port.
- Keep one server per task and reuse it for every check.
- Stop it by its port: `lsof -ti tcp:5199 -sTCP:LISTEN | xargs kill`. A name match (`pkill -f vite`) reaches the owner's server too.

## Browsers

- Look at the page through `launch()` in `scripts/browser/cdp.mjs` ([README](../../../scripts/browser/README.md)): a headless Chromium with no window, a temporary profile and its own process, so it cannot move the owner's focus or tabs.
- Tools that drive the owner's real browser or screen (Claude in Chrome, computer use, the app's built-in browser) are denied in `.claude/settings.json`. A project that needs them removes that block.
- Open one browser per script and take every frame in it. Close it in a `finally` block with `page.close()`.
- Wait with `settle`, or `waitUntil(expression, timeout)` with a timeout above 15 s: a cold server takes longer to load.
- The tooling ends leftovers itself: `launch` kills its browsers when the script throws, times out or is interrupted, and ends the orphans of a script that was killed outright. `pnpm browser:cleanup` ends every one, and a `SessionEnd` hook in `.claude/settings.json` ends the orphans when a Claude Code session closes.

## Before you finish

Each line prints nothing or `0`:

```bash
pgrep -f 'user-data-dir=.*browser-check-' | wc -l   # headless browsers
ls -d "$TMPDIR"/browser-check-* 2>/dev/null | wc -l # their profiles
lsof -ti tcp:5199 -sTCP:LISTEN                      # your dev server; repeat for every port you used
git worktree list                                   # one line: the main checkout
```

Anything left: `pnpm browser:cleanup`, the `kill` line above, `git worktree remove --force <path>`. Say in the report what you found left behind and what you ended.

## Worktrees

A worktree of another commit compares two builds in a browser. It has no `node_modules`: link them from the main checkout (`ln -s <repo>/node_modules node_modules`). Start its server with `./node_modules/.bin/vite --host --port <port> --strictPort`, because `pnpm dev` fails its dependency check there. Remove the worktree and stop that server when the comparison is done.
