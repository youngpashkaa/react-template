---
paths:
  - 'src/**/*.{ts,tsx}'
  - 'eslint.config.js'
  - '.prettierrc'
  - '.prettierignore'
  - 'tsconfig*.json'
---

# TypeScript and lint rules

- TypeScript is `strict`, with `noUnusedLocals`, `noUnusedParameters` and `noFallthroughCasesInSwitch`. `noImplicitAny` is off. Unused variables fail `pnpm typecheck` and `pnpm build`.
- Prettier: no semicolons, single quotes, 120 columns, trailing commas `es5`. ESLint applies Prettier (`eslint-plugin-prettier`), so run `pnpm lint` instead of formatting by hand. There is no separate Prettier script.
- ESLint flat config: TypeScript recommended, `react-hooks` (rules-of-hooks is an error, exhaustive-deps a warning), `react-refresh` (warning), `simple-import-sort` (error), Prettier.
- Import groups are `react`, then packages, then `@` aliases. The sorter fixes this; run `pnpm lint`.
- Do not disable a lint rule to get past an error; fix the cause or ask.
- Prefer named exports. A component file exports components only (`react-refresh/only-export-components`).
- Do not write comments in `src` TypeScript and TSX: no `//`, `/* */` or JSDoc, and do not leave commented-out code. ESLint `local/no-comments` fails on them. Make the code say it through names and structure; put the reason for a change in the commit message. Tooling directives are allowed: `eslint-*`, `@ts-*`, `prettier-ignore` and `/// <reference>`. They do not excuse disabling a rule to get past an error. The rule does not cover CSS or `scripts/`.
- Warnings do not block commits. Mention any you leave behind.

Exact settings are in `eslint.config.js`, `.prettierrc` and `tsconfig.json`. Change a convention and its configuration together.
