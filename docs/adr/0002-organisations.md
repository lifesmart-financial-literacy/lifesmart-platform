# ADR 0002: Organisations beside the staff access ladder

- **Status:** Proposed
- **Date:** 2026-12-05
- **Implementation:** `apps/accounts` (migration `0015_organisations.sql`, admin Organisations
  section, `orgs:create` / `orgs:entitle` / `orgs:invite`), `packages/permissions` (tenant catalogue)

## Context

LifeSmart Accounts is one staff directory. `user.organisation` is a text label, invites are
global, and tool access is a per-person bundle of staff permissions (`Owner` down to `Viewer`).
Those keys are LifeSmart-wide powers (`buzzer.schools.manage`, `fq.admin`,
`accounts.roles.manage`). Handing them to a school or a business would make that person a
LifeSmart administrator.

Pupils stay account-free, as in [ADR 0001](./0001-single-sign-on.md). Schools and businesses
still need a way to sign in and receive only the tools that organisation should have.

## Decision

Keep the staff ladder. Add a second plane beside it.

- **Employees** (`principal = employee`) keep `user_role`, custom roles and overrides. Their
  OIDC `permissions` claim stays the staff catalogue. New `@lifesmartfinance.com` sign-ups
  stay employees and still default to Staff. Existing users migrate to `employee`.
- **External people** (`principal = external`) never receive an access level, a custom staff
  role, or a staff override. Assigning Owner, Admin, Leadership, Staff, Intern or Viewer is
  rejected unless the account is an employee.
- **Tool access** for an external person is the intersection of an active organisation, an
  entitlement that is `active` or `trial` and in date, and an organisation role that includes
  that tool. A suspended organisation, a paused tool, a passed end date, or a removed
  membership drops the tool on the next token.
- **Tenant permissions are a separate catalogue** from `PERMISSIONS`. They are not on the staff
  list, so Admin and Owner `*` do not become "every school". A tenant key is only meaningful
  together with `org_id`. Staff tools (Accounts admin, API keys, suite analytics, Wrapped, and
  the existing `buzzer.*` / `fq.*` / `home.admin` keys) cannot be granted to an organisation.
- **Organisation roles** are `owner`, `admin` and `member`. Owner and admin receive the admin
  key set for every entitled tool, plus member management. A member receives the member set
  only. The school-admin console that will use these roles is not part of this change.
- **Support is not membership.** An employee with `accounts.orgs.support` can open a customer
  organisation in an audited support session. The session carries the organisation and
  `support: true`. It does not consume a seat, does not add the employee to the member list,
  and does not mix tenant keys into the staff `permissions` array.
- **A trust does not inherit a school's tools.** `parent_id` only groups organisations in the
  admin list. Access is whatever is ticked on that organisation.
- **One login can belong to more than one organisation.** The session stores the active
  organisation. More than one external membership shows a switcher on the account page.
- **A staff account is not also a customer.** Someone who already has an employee account and
  is invited to a school stays an employee. They reach that organisation through a support
  session. A second email is the customer identity.
- **Domains.** A domain sits on at most one organisation. Attaching it stops it being a global
  staff sign-up, even if it remains on the employee allowlist. `signup_policy = domain` creates
  an external member with role `member`. `invite` still requires an invite.
- **`user.organisation` stays** as a legacy label. Organisations are not created from that free
  text. For an external person, and for an employee in a support session, the profile's
  organisation name comes from the active organisation. An employee's own text label is left
  as they saved it, until the date in [old paths](../infrastructure/legacy.md).

The customer tools in this catalogue are LifeSmart.live (`live`), Financial Quiz
(`financial-quiz`), Net Worth (`networth`) and LifeSmart Home (`home`, launcher only).

New staff keys, on Owner and Admin, with Leadership able to view: `accounts.orgs.view`,
`accounts.orgs.manage`, `accounts.orgs.members`, `accounts.orgs.entitlements`,
`accounts.orgs.support`. Staff and below cannot.

## Consequences

Turning a tool on for a school puts it on that person's token and in the Accounts directory.
Buzzer, Financial Quiz, Home and the other apps still enforce their own doors until each one
is taught to read `principal`, `org_id` and `entitlements`. `LIFESMART_PERMISSIONS_ENFORCED`
stays off for the staff keys.

Out of this change: a console where a school admin invites their own teachers (the roles are
stored now so that console does not need a schema change), Stripe billing, pupil accounts, and
folding Buzzer schools or Financial Quiz organisations into this table. Those app records can
later store `accounts_organisation_id` as a link.

The internal LifeSmart organisation (`slug = lifesmart`) is a directory of employees. It is
not entitled to customer tools and cannot be suspended from the create flow.
