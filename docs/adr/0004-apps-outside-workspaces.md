# ADR 0004: Apps keep their own lockfiles

- **Status:** Accepted
- **Date:** 2026-12-24
- **Implementation:** `scripts/check-versions.mjs`, `.github/dependabot.yml`

## Context

`packages/*` are npm workspaces with one lockfile. `apps/accounts` and `apps/analytics` each have
a `package.json` and a lockfile of their own. That looked like an oversight: the same dependency
could be on different versions, and two installs are needed to work on both.

It had started to cause trouble. Analytics was on `motion` 12 while our own motion package was
built with 15. Dependabot only read the lockfile at the root, so neither app was ever offered an
update, security fixes included. Analytics had no checks on pull requests.

## Decision

Keep the apps out of the workspaces, and deal with the drift directly.

- **What is released stays small and predictable.** A release installs one app from its own
  lockfile. In a workspace, a change to a package's development tools would change what the
  sign-in Worker is built from.
- **The apps do not depend on the packages through npm.** They read the few files they share by
  path, so a workspace would link nothing.
- **Shared dependencies stay on the same major version.** `npm run lint` fails when they do not.
- **Dependabot reads all three lockfiles.** Its merges reach staging only. Production releases are
  started by a person.
- **Each app has its own checks** on pull requests that touch it.

## Consequences

Working on an app still needs an install in its folder, which `npm run setup` does. A dependency
that all three use gets three pull requests, not one. Look at this again if an app starts to import
the packages by name.
