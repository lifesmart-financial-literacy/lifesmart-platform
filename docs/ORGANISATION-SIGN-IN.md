# Organisation sign-in and directories

How a school or business signs its people in with its own accounts, and keeps its people in LifeSmart
in step with a list it already looks after. Owners set both up in their own portal, under
**Set up**. Both need a proven domain (**Domains**) first: we only ever
trust an organisation about addresses at domains it has proven.

Tested against stand-ins for each provider, not yet against a real Entra, Google, Okta or Wonde
tenant. Do a first set-up with one friendly organisation before offering it widely.

## Single sign-on

1. In your provider, make a new app. Entra: **App registrations** for OpenID Connect, or
   **Enterprise applications** for SAML. Google Workspace: an OAuth client for OpenID Connect, or
   **Web and mobile apps** for SAML.
2. In LifeSmart open **Single sign-on**. For OpenID Connect enter the issuer, client ID and client
   secret. For SAML paste the metadata file.
3. Copy the addresses LifeSmart shows into your provider.
4. **Try it now.** The connection works for the next 15 minutes, whether or not it is on.
5. Choose who uses it. **Everyone except owners** refuses passwords and Google for everyone else.
   Owners always keep another way in, and passkeys keep working.

| Provider | Issuer (OpenID Connect)                              |
| -------- | ---------------------------------------------------- |
| Entra ID | `https://login.microsoftonline.com/<tenant id>/v2.0` |
| Google   | `https://accounts.google.com`                        |
| Okta     | `https://<your company>.okta.com`                    |

SAML answers must be signed (the assertion itself), and must reply to a sign-in LifeSmart started.
Starting from the provider's own app tile is refused, because it cannot be told apart from an attack.

### Who gets which account

- Nobody has that address yet: an account is made, confirmed, and joins as a member.
- Someone has it and has confirmed it: the two are linked.
- Someone has it but never confirmed it: refused. They sign in with their password and confirm
  first. Otherwise a person who signed up with somebody else's address would share their account.
- The address is not at a proven domain, or belongs to LifeSmart staff: refused.
- There are no seats left: they are signed in, but do not join until there is room.

The last failure and its reason are shown on the page and in the organisation's history.

## Directories

One list per organisation.

| Source           | How                               | Needs                                                                                                                                                        |
| ---------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SCIM 2.0         | The provider tells us at once     | The address and token from the page                                                                                                                          |
| Microsoft 365    | We read chosen groups once a day  | An app with `GroupMember.Read.All` and `User.Read.All` (application, admin consent)                                                                          |
| Google Workspace | We read chosen groups once a day  | A service account with domain-wide delegation for `admin.directory.group.readonly` and `admin.directory.user.readonly`, and an administrator to read them as |
| Wonde            | We read a school's staff each day | The school's Wonde ID, and a token allowed to read employees and their contact details                                                                       |

- The first list is only shown. Nothing happens until an owner agrees.
- After that it runs by itself, but a list that would remove more than 5 people and more than a
  fifth of those it manages waits for an owner, and owners and admins get an email.
- An empty list, or one we cannot read, changes nothing.
- Leaving the list removes someone from the organisation and signs them out everywhere, connected
  apps included. Their account stays, because it is theirs.
- Owners are never removed or changed. Admins chosen by hand stay admins until a group on the list
  is set to make admins.
- A group on the list can fill a LifeSmart group. People added to that group by hand stay.
- Pupils are never read. Wonde is asked for staff only, and home addresses are ignored.

SCIM supports Users and Groups, `eq` filters, paging and PATCH. It does not support bulk or sorting.

## For developers

- `src/orgs/connections.ts` feeds the Better Auth SSO plugin from our own table. Its routes for
  registering providers are switched off.
- `src/orgs/directory.ts` compares a list with who is here. Every source ends there.
- `src/orgs/scim.ts` is the SCIM API, and `src/orgs/rosters.ts` reads the other three.
- A sync makes 40 changes at a time, about 11 queries each. The hourly job finishes the rest.
- Every new account starts as `employee`, so anything that makes one for an organisation must call
  `makeExternal`.
