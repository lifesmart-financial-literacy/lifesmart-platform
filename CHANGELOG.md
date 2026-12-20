# Changelog

Published packages are versioned with Changesets. Each package keeps its own changelog:

- [packages/analytics/CHANGELOG.md](packages/analytics/CHANGELOG.md)
- [packages/auth-client/CHANGELOG.md](packages/auth-client/CHANGELOG.md)
- [packages/money-core/CHANGELOG.md](packages/money-core/CHANGELOG.md)
- [packages/motion-react/CHANGELOG.md](packages/motion-react/CHANGELOG.md)
- [packages/profile-client/CHANGELOG.md](packages/profile-client/CHANGELOG.md)
- [packages/tokens/CHANGELOG.md](packages/tokens/CHANGELOG.md)

Add a changeset when a published package changes (`npm run changeset`). See [docs/publishing.md](docs/publishing.md).

## Accounts app

- Two-step sign-in and passkeys (ENG-35): TOTP with backup codes and WebAuthn passkeys, enforced for
  admin-level roles after a 14 day grace period, support-assisted reset and audit trail. See
  [docs/accounts-access.md](docs/accounts-access.md).
