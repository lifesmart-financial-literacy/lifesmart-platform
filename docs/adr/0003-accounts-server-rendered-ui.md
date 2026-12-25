# ADR 0003: Accounts stays server-rendered, with typed components

- **Status:** Accepted
- **Date:** 2026-12-24
- **Implementation:** `apps/accounts/src/ui`, `apps/accounts/src/client`

## Context

`apps/accounts/web` held a React and Tailwind copy of the account page: `App.tsx`, shadcn-style
components and 45 animated icon files. Only the Vite dev server ever loaded it. The Worker never
served it, it drifted from the real page, and it added fourteen dependencies and a second
typecheck. The [design guide](../design/README.md) says accounts must not become a React SPA.

The reason someone built it was real, though. The served pages were long HTML strings, so markup
had no types and no reuse.

## Decision

- Delete `apps/accounts/web`. It stays in git history (last present at `a53ffe4`).
- Keep rendering on the server, with `script-src 'self'` and no inline script.
- Get the types and reuse from Hono's JSX, which renders to a string in the Worker and ships no
  runtime to the browser.
- Browser behaviour stays in small external scripts under `/assets`.

## Consequences

Sign-in keeps working before any script loads. There is one implementation of each page.
Anything that needs rich client state has to be built as progressive enhancement, which is slower
to write than React and is the price of the sign-in page staying small.
