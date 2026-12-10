---
paths:
  - 'package.json'
  - 'pnpm-workspace.yaml'
  - '.husky/**'
  - '*.config.{ts,js}'
  - 'knip.json'
  - 'AGENTS.md'
  - 'CLAUDE.md'
  - 'README.md'
  - 'docs/agents/**'
---

# Commands, checks and maintenance

## Choosing checks

| Change                                    | Run                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------ |
| TypeScript or TSX                         | `pnpm typecheck`, `pnpm lint:check`                                      |
| Files, exports or dependencies added      | the above plus `pnpm knip`                                               |
| Vite config, aliases, CSS or `index.html` | `pnpm build`                                                             |
| Docs only                                 | no tool covers them; check links and paths by hand                       |

- Before opening a PR or pushing, run `pnpm check`: `typecheck`, `lint:check` and `knip` in sequence, stopping at the first failure. Do not run it on every commit; the table above says which checks a given change needs. There is no separate Prettier check: `lint:check` enforces Prettier (formatting and Tailwind class order) through `eslint-plugin-prettier`. It does not run `pnpm build`; run that too when the table above asks for it. The commit hook (see Hooks) does not run it, so nothing catches a skipped check; CI does not exist yet.
- After adding, removing or updating a dependency, run `pnpm audit`. It is not part of `pnpm check`: it needs network access and fails on any known advisory, including one published after your last install, which would block unrelated work. Fix a finding as described under Dependencies; do not skip the check.
- `pnpm lint:check` lints the whole repo, not just `src`. Prettier ignores `src/index.css` and does not see `.json` or `.md` files, because ESLint only lints `js` and `ts` files.
- Do not report a check as passed unless you ran it. Name anything you did not verify.
- The dev server uses HTTPS with a self-signed certificate. Run `pnpm dev` only when the task needs a browser.
- Dev servers, headless browsers and worktrees you start are yours to stop, and the owner's are not yours to touch: [local-processes.md](local-processes.md). Check that nothing is left before you finish.

## Hooks

Husky runs `pnpm pre-commit` → `lint-staged` on commit. It runs `eslint --cache --fix` and `prettier --write` on the staged `js`, `jsx`, `ts` and `tsx` files only. Do not bypass the hook with `--no-verify`.

## Dependencies

- Package manager is pnpm; the version is pinned by `packageManager`.
- `pnpm-workspace.yaml` holds `overrides` (security pins) and `allowBuilds`. Do not remove or loosen an override without checking why it exists in git history.
- To fix an audit advisory in a transitive dependency, first refresh the lockfile: `pnpm update --depth Infinity <package>`. Touch `overrides` only if that does not resolve it, and ask first.
- Add a dependency only when asked. Knip reports unused ones.
- `knip.json` treats the top-level barrels (`src/*/index.ts`) as public entry points, so the template's unused building blocks are not reported. Files and exports not reachable from `src/main.tsx` or a barrel are.

## Maintaining these docs

- Edit rules only in `docs/agents/rules`. `.claude/rules` is a relative symlink to that directory.
- `AGENTS.md` is the single entry point and the only file Codex loads automatically. `CLAUDE.md` only imports it. Keep `AGENTS.md` short; detail goes in a profile.
- Each fact has one home. Link to it instead of repeating it.
- Do not write dependency versions in the docs; read `package.json`.
- When a profile is added, renamed or removed, update the table in `AGENTS.md` and the map in `docs/agents/README.md` in the same change.
- When a check is added or removed, update the enforcement table in `AGENTS.md`.
- A rule is not "enforced" until a tool enforces it. Say "review only" otherwise.
- Commit messages follow Conventional Commits.
