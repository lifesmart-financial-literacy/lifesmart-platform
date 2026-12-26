# What is kept, and for how long

Made from `apps/accounts/src/governance/data-map.ts`. Do not edit it by hand. After a change, run
`npx vitest run test/data-protection.pg.test.ts -u` in `apps/accounts`.

The nightly jobs `data-retention`, `log-retention` and `closed-accounts` do the deleting.

## Account

Knowing who somebody is, and showing them their account.

| Table                 | Holds                                                     | Kept                                           | When the account is deleted | In the download                                                            |
| --------------------- | --------------------------------------------------------- | ---------------------------------------------- | --------------------------- | -------------------------------------------------------------------------- |
| `user`                | Name, email, picture, job title, time zone, email choices | Until the account is deleted                   | With account                | `account`                                                                  |
| `user_setting`        | Text size, contrast, motion, language and accent colour   | Until the account is deleted                   | With account                | `display`                                                                  |
| `onboarding_progress` | Which first steps are done                                | Until the account is deleted                   | With account                | `firstSteps`                                                               |
| `saved_view`          | Searches they saved in Admin                              | Until the account is deleted                   | With account                | `savedSearches`                                                            |
| `account_deletion`    | That they asked to delete the account, and when it goes   | 7 days                                         | With account                | `deletion`                                                                 |
| `data_copy_link`      | Links to a copy of their data                             | 1 day                                          | With account                | No. Security keys and codes are left out, because a copy would be a way in |
| `user_lifecycle`      | Leaving date and reason                                   | Until the account is deleted                   | With account                | `leaving`                                                                  |
| `email_change`        | Old and new address of an email change                    | 1 year                                         | With account                | `emailChanges`                                                             |
| `invite`              | Name, email and job title on an invitation                | 1 year after it is used, withdrawn or runs out | Deleted                     | `invitations`                                                              |
| `invite_link`         | Links they made for a group to join an organisation       | 1 year after it is used, withdrawn or runs out | With account                | No. It holds nothing about them but that they made it                      |
| `invite_template`     | Saved answers for the invitation form                     | While it is in use                             | Nothing personal            |                                                                            |
| `invite_role`         | Roles an invitation gives                                 | As long as the invitation                      | Nothing personal            |                                                                            |
| `firebase_link`       | Their id in LifeSmart Home                                | Until the account is deleted                   | With account                | `homeAccount`                                                              |

## Signing in

Letting the right person in, and keeping others out.

| Table               | Holds                                                          | Kept                                                          | When the account is deleted | In the download                                                            |
| ------------------- | -------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------- | -------------------------------------------------------------------------- |
| `account`           | How they sign in, and a scrambled password                     | Until the account is deleted                                  | With account                | `signInMethods`                                                            |
| `passkey`           | Passkeys: name, kind and public key                            | Until the account is deleted                                  | With account                | `passkeys`                                                                 |
| `two_factor`        | The key of their authenticator app, encrypted                  | Until the account is deleted                                  | With account                | No. Security keys and codes are left out, because a copy would be a way in |
| `session`           | Devices signed in: browser, IP address, town and country       | Set in Admin, System. 30 days after it ends unless changed    | With account                | `devices`                                                                  |
| `session_auth`      | How you proved it was you each time                            | Until you are signed out                                      | With account                | No. Security keys and codes are left out, because a copy would be a way in |
| `step_up`           | When they last proved who they are                             | Until you are signed out                                      | With account                | No. Security keys and codes are left out, because a copy would be a way in |
| `step_up_challenge` | A code being typed                                             | Minutes                                                       | With account                | No. Security keys and codes are left out, because a copy would be a way in |
| `mfa_grace`         | When two-step sign-in was first asked for                      | Until the account is deleted                                  | With account                | `twoStepAskedAt`                                                           |
| `verification`      | Links and codes sent by email                                  | Set in Admin, System. 7 days after it runs out unless changed | Deleted                     | No. Security keys and codes are left out, because a copy would be a way in |
| `sign_in_attempt`   | Each try: address typed, scrambled IP address, country, device | 92 days. Address, IP address and device go after 30 days      | Deleted                     | `signInAttempts`                                                           |
| `recovery_contact`  | Somebody who can help them back in                             | Until the account is deleted                                  | With account                | `recoveryContact`                                                          |
| `recovery_request`  | Requests to get back in                                        | 1 year                                                        | With account                | `recoveryRequests`                                                         |
| `emergency_account` | That this is a break-glass account                             | Until the account is deleted                                  | With account                | No. Staff only                                                             |
| `admin_presence`    | When Admin was last used                                       | Until you are signed out                                      | With account                | No. Security keys and codes are left out, because a copy would be a way in |
| `jwks`              | Keys that sign tokens                                          | While it is in use                                            | Nothing personal            |                                                                            |
| `rate_counter`      | Counts of requests, from scrambled addresses                   | 2 days                                                        | Nothing personal            |                                                                            |

## Apps

Signing people in to LifeSmart apps with one account.

| Table                    | Holds                          | Kept                         | When the account is deleted | In the download                                                            |
| ------------------------ | ------------------------------ | ---------------------------- | --------------------------- | -------------------------------------------------------------------------- |
| `oauth_consent`          | Which apps they agreed to      | Until the account is deleted | With account                | `connectedApps`                                                            |
| `oauth_access_token`     | Keys apps hold for them        | 7 days after it runs out     | With account                | No. Security keys and codes are left out, because a copy would be a way in |
| `oauth_refresh_token`    | Keys apps hold for them        | 7 days after it runs out     | With account                | No. Security keys and codes are left out, because a copy would be a way in |
| `oauth_client`           | The apps themselves            | While it is in use           | Nothing personal            |                                                                            |
| `oauth_client_assertion` | Used one-time proofs from apps | 7 days                       | Nothing personal            |                                                                            |
| `oauth_client_resource`  | What each app may ask for      | While it is in use           | Nothing personal            |                                                                            |
| `oauth_resource`         | What apps can ask for          | While it is in use           | Nothing personal            |                                                                            |

## Access

Deciding what somebody may see and do.

| Table                 | Holds                                              | Kept                         | When the account is deleted | In the download  |
| --------------------- | -------------------------------------------------- | ---------------------------- | --------------------------- | ---------------- |
| `user_role`           | Their access level and roles                       | Until the account is deleted | With account                | `roles`          |
| `permission_override` | Exceptions to their role                           | Until the account is deleted | With account                | `exceptions`     |
| `access_request`      | Apps they asked for, and the answer                | 2 years after it is answered | With account                | `accessRequests` |
| `access_review`       | Dates of access reviews                            | 3 years                      | Nothing personal            |                  |
| `access_review_item`  | Name, email and level of people with strong access | 3 years                      | Made anonymous              | No. Staff only   |
| `role`                | Roles                                              | While it is in use           | Nothing personal            |                  |
| `role_permission`     | What each role allows                              | While it is in use           | Nothing personal            |                  |
| `allowed_domain`      | Email domains that may sign up                     | While it is in use           | Nothing personal            |                  |

## Organisations

Running a school's or business's account. The organisation decides who is in it.

| Table                          | Holds                                                   | Kept                                       | When the account is deleted                                                                                                        | In the download                                                            |
| ------------------------------ | ------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `organisation`                 | Name, settings, and the people it asked us to contact   | Until the organisation is deleted          | Kept. The organisation chooses its contacts, and can change them at any time                                                       | No. The organisation chooses its contacts, and can change them at any time |
| `organisation_member`          | Which organisations they are in, and their role         | Until the account is deleted               | With account                                                                                                                       | `organisations`                                                            |
| `organisation_group_member`    | Their classes, departments and groups                   | Until the account is deleted               | With account                                                                                                                       | `groups`                                                                   |
| `organisation_tool_access`     | Tools shared with them                                  | Until the account is deleted               | With account                                                                                                                       | `tools`                                                                    |
| `user_org_context`             | Which organisation they are working in                  | Until the account is deleted               | With account                                                                                                                       | `workingIn`                                                                |
| `directory_person`             | Name and email from the school's own system             | Until the school removes them, then 1 year | Kept. It is the school's list, and we follow it. Removing it here would only bring it back. Rows the school has closed are deleted | `directory`                                                                |
| `directory_group`              | Groups in the school's own system                       | Until the organisation is deleted          | Nothing personal                                                                                                                   |                                                                            |
| `directory_group_person`       | Who is in those groups                                  | Until the organisation is deleted          | Nothing personal                                                                                                                   |                                                                            |
| `directory_run`                | What each update from the school's system changed       | 90 days                                    | Kept. Gone within 90 days, and part of the school's record until then                                                              | No. Gone within 90 days, and part of the school's record until then        |
| `organisation_request`         | Seats and tools asked for, and by whom                  | 2 years after it is answered               | Made anonymous                                                                                                                     | `organisationRequests`                                                     |
| `organisation_support_session` | Times LifeSmart staff opened a customer's organisation  | 1 year                                     | With account                                                                                                                       | No. Staff only                                                             |
| `organisation_connection`      | Settings of the school's own sign-in                    | Until the organisation is deleted          | Nothing personal                                                                                                                   |                                                                            |
| `organisation_directory`       | Settings of the school's own system                     | Until the organisation is deleted          | Nothing personal                                                                                                                   |                                                                            |
| `organisation_domain`          | Email domains                                           | Until the organisation is deleted          | Nothing personal                                                                                                                   |                                                                            |
| `billing_plan`                 | Plans on offer                                          | While it is in use                         | Nothing personal                                                                                                                   |                                                                            |
| `billing_customer`             | The organisation's number in Stripe                     | Until the organisation is deleted          | Nothing personal                                                                                                                   |                                                                            |
| `billing_subscription`         | What the organisation pays for                          | Until the organisation is deleted          | Nothing personal                                                                                                                   |                                                                            |
| `billing_invoice`              | The organisation's invoices. Stripe keeps the originals | Until the organisation is deleted          | Nothing personal                                                                                                                   |                                                                            |
| `stripe_event`                 | Which messages from Stripe have been dealt with         | 90 days                                    | Nothing personal                                                                                                                   |                                                                            |
| `organisation_entitlement`     | Which tools they have                                   | Until the organisation is deleted          | Nothing personal                                                                                                                   |                                                                            |
| `organisation_group`           | Names of groups                                         | Until the organisation is deleted          | Nothing personal                                                                                                                   |                                                                            |
| `organisation_logo`            | Logo                                                    | Until the organisation is deleted          | Nothing personal                                                                                                                   |                                                                            |

## Help and email

Answering questions, and sending the emails an account needs.

| Table               | Holds                                            | Kept                                            | When the account is deleted                   | In the download                                                            |
| ------------------- | ------------------------------------------------ | ----------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------- |
| `support_request`   | Messages to support                              | 1 year after it is closed                       | Deleted                                       | `supportRequests`                                                          |
| `staff_note`        | Notes staff wrote about an account               | Until the account is deleted                    | Deleted                                       | No. Can be about other people too, so a person checks it before it is sent |
| `entity_tag`        | Labels staff put on an account                   | Until the account is deleted                    | Deleted                                       | No. Sent with the notes, once checked                                      |
| `email_log`         | Address, subject and whether each email arrived  | Set in Admin, Settings. 180 days unless changed | Deleted                                       | `emailsSent`                                                               |
| `email_suppression` | Addresses we must not write to                   | Until somebody removes it                       | Kept. Without it we would write to them again | No. Without it we would write to them again                                |
| `email_wording`     | The words of our emails                          | While it is in use                              | Nothing personal                              |                                                                            |
| `notice`            | Notices shown at the top of pages                | 1 year after it ends                            | Nothing personal                              |                                                                            |
| `sent_alert`        | Which reminders were sent, so none is sent twice | 1 year                                          | Deleted                                       | No. An internal marker                                                     |

## Records

Showing what happened, and that rules were followed.

| Table               | Holds                                                        | Kept                                                                 | When the account is deleted                                                                | In the download           |
| ------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------- |
| `security_event`    | Changes to their account: what, when, device and town        | 1 year                                                               | With account                                                                               | `securityActivity`        |
| `audit_log`         | What staff and organisation admins did, and to whom          | Set in Admin, Settings. 30 days unless changed                       | Kept. It is evidence, sealed so that nobody can change it, and it goes when its time is up | `actionsYouTook`          |
| `audit_chain`       | The seal on the audit log                                    | While it is in use                                                   | Nothing personal                                                                           |                           |
| `audit_checkpoint`  | The seal on the audit log                                    | While it is in use                                                   | Nothing personal                                                                           |                           |
| `audit_copy`        | How far the audit log has been copied                        | While it is in use                                                   | Nothing personal                                                                           |                           |
| `policy_version`    | Our policies                                                 | While it is in use                                                   | Nothing personal                                                                           |                           |
| `policy_acceptance` | Who agreed to which policy, and when                         | Until the account is deleted, then 6 years from the date they agreed | Kept. Proof of an agreement. Only an id is left, which no longer leads to anybody          | `policies`                |
| `analytics_choice`  | When they allowed or refused analytics                       | Until the account is deleted                                         | With account                                                                               | `analyticsChoices`        |
| `view_as`           | Staff looking at an account to help                          | Minutes                                                              | With account                                                                               | No. Also in the audit log |
| `key_audit`         | Changes to API keys, by staff                                | As long as the audit log                                             | Nothing personal                                                                           |                           |
| `analytics_event`   | Anonymous counts of pages and buttons, if the visitor agreed | Set in Admin, System                                                 | Nothing personal                                                                           |                           |

## Running the service

Nothing here is about a customer.

| Table                 | Holds                                               | Kept                   | When the account is deleted | In the download |
| --------------------- | --------------------------------------------------- | ---------------------- | --------------------------- | --------------- |
| `mcp_token`           | Tokens and encrypted copies for the developer tools | 90 days after they end | Nothing personal            |                 |
| `mcp_request`         | Requests made with the developer tools              | 30 days                | Nothing personal            |                 |
| `api_keys`            | Keys of our apps                                    | While it is in use     | Nothing personal            |                 |
| `api_key_use`         | Use of those keys                                   | 30 days                | Nothing personal            |                 |
| `webhook_endpoint`    | Where apps are told about changes                   | While it is in use     | Nothing personal            |                 |
| `webhook_event`       | What changed, by id only                            | 30 days                | Nothing personal            |                 |
| `webhook_delivery`    | Whether apps were told                              | 30 days                | Nothing personal            |                 |
| `job_run`             | Nightly jobs                                        | 30 days                | Nothing personal            |                 |
| `job_state`           | Nightly jobs                                        | While it is in use     | Nothing personal            |                 |
| `backup_run`          | Backups made                                        | 1 year                 | Nothing personal            |                 |
| `feature_flag`        | Features being tried                                | While it is in use     | Nothing personal            |                 |
| `platform_setting`    | Settings                                            | While it is in use     | Nothing personal            |                 |
| `log_settings`        | Settings                                            | While it is in use     | Nothing personal            |                 |
| `onboarding_settings` | Settings                                            | While it is in use     | Nothing personal            |                 |
| `schema_migrations`   | Versions of the database                            | While it is in use     | Nothing personal            |                 |

## Who else handles it

| Company    | What it does                                                                    | What it sees                                                                           | Where                              |
| ---------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------- |
| Cloudflare | Runs the service and protects it from attack                                    | Everything, while it is being used                                                     | Closest data centre to the visitor |
| Neon       | Keeps the database                                                              | Everything in the list above                                                           | London                             |
| Resend     | Sends our emails                                                                | Name, email address and the email itself                                               | To be confirmed                    |
| Google     | Signs people in who choose Google, and Firebase signs them in to LifeSmart Home | Name, email address and picture, only for those people                                 | To be confirmed                    |
| Microsoft  | Signs people in who choose Microsoft                                            | Name and email address, only for those people                                          | To be confirmed                    |
| Stripe     | Takes payments, for organisations that pay through their account                | Organisation name, billing email address, and the card or bank details given to Stripe | To be confirmed                    |
