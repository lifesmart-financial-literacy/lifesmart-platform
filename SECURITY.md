# Security policy

## Supported versions

Security fixes land on `main`. Accounts and analytics deploys follow the workflows in this repository.

## Reporting a vulnerability

Do not open a public GitHub issue for a security finding.

Report it privately:

- [Open a private advisory](https://github.com/lifesmart-financial-literacy/lifesmart-platform/security/advisories/new)
- Or contact LifeSmart engineering through your usual LifeSmart channel

Include what is wrong, what someone could do with it, how to reproduce it, and whether it is local, staging, or production. Call out Accounts sign-in, Neon, or OAuth if those are involved.

You should receive an acknowledgement within a few working days.

## Secrets

Do not commit `.dev.vars`, OAuth client secrets, Neon connection strings, or API tokens. Published packages under `packages/*` must not embed credentials. If a credential leaks, rotate it and tell the team.
