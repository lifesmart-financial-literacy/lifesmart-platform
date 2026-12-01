# LifeSmart platform - agent notes

Shared packages, reusable CI, infrastructure docs, and the accounts app
(`apps/accounts`) live in this repository.

Never write the em dash character in code, comments, docs, commit messages or UI copy. Use a hyphen (-), a comma, a colon or two sentences instead. Run `npm run fix:dashes` if any slip in.

## UI and motion

Canonical guide: https://github.com/lifesmart-financial-literacy/lifesmart-platform/blob/main/docs/design/README.md

The always-applied rule is `.cursor/rules/lifesmart-ui.mdc`.

- Design tokens live in `packages/tokens` (colour, type, radius, shadow,
  duration, easing, springs, and `motion.css` utilities).
- React helpers live in `packages/motion-react`.
- The accounts app is server-rendered HTML on a Hono Worker. Do not turn
  it into a React or Vue SPA. Apply the standard with tokens, CSS motion
  utilities, page enters, micro-interactions and skeletons, and keep the
  CSP (`script-src 'self'`) intact.

Respect `prefers-reduced-motion`, animate only `transform` and `opacity`,
and do not invent a one-off duration or colour.
