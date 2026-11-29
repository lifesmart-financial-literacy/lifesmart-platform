# Contributing to lifesmart-platform

## Branch and PR flow

- Branch from `main`.
- Open a pull request with a clear description of what changed and how
  you tested it.
- Add a [changeset](./.changeset/README.md) when you change a published
  package (`packages/*`).

## Local quality bar

From the repo root:

```sh
npm ci
npm run check
```

Accounts-app work is tested from `apps/accounts` (`npm test`, `npm run typecheck`).

## UI and motion

LifeSmart apps share a design and motion standard: shadcn/ui (or shadcn-vue),
Motion, LifeSmart tokens, and accessible micro-interactions.

Read the canonical guide before changing UI:

https://github.com/lifesmart-financial-literacy/lifesmart-platform/blob/main/docs/design/README.md

The short agent rule is in `.cursor/rules/lifesmart-ui.mdc`. In particular:
respect `prefers-reduced-motion`, animate only `transform` and `opacity`,
use token durations and easings, prefer skeletons to spinners, and add page
transitions plus button/card micro-interactions.
