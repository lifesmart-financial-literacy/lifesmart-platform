# Data protection

For LifeSmart Accounts: sign-in, organisations and the admin area. Each LifeSmart app keeps its own
data and needs its own version of this.

> **Draft.** The facts come from the code and are tested. The legal parts (lawful basis, roles,
> transfers, how long things are kept) need checking by whoever is responsible for data protection
> at LifeSmart before a school is given them.

| Read this                                   | For                                                      |
| ------------------------------------------- | -------------------------------------------------------- |
| [For schools](./schools.md)                 | The answers a school asks for before it signs up         |
| [Retention schedule](./retention.md)        | Every table: what it holds, how long, what deletion does |
| [Requests from people](./requests.md)       | How to answer "send me my data" and "delete me"          |
| [Impact assessment](./impact-assessment.md) | What a DPIA for a school should cover, with our answers  |
| [If data is lost or leaked](./incidents.md) | What to do in the first 72 hours                         |

## Record of processing

Who decides why data is used is the **controller**. Who handles it for them is the **processor**.

| Whose data                                 | Controller             | LifeSmart is | Why                                                         | Lawful basis (to confirm)                  |
| ------------------------------------------ | ---------------------- | ------------ | ----------------------------------------------------------- | ------------------------------------------ |
| Staff and pupils a school or business adds | The school or business | Processor    | Letting them use the tools it chose                         | Set by the school. Usually its public task |
| People who sign up by themselves           | LifeSmart              | Controller   | Giving them the account they asked for                      | Contract                                   |
| Everyone who signs in                      | LifeSmart              | Controller   | Keeping accounts safe: sign-in attempts, devices, audit log | Legitimate interests                       |
| LifeSmart staff                            | LifeSmart              | Controller   | Running the service                                         | Legitimate interests                       |
| Visitors who agree to analytics            | LifeSmart              | Controller   | Improving pages, from anonymous counts                      | Consent                                    |

- **What:** see the [retention schedule](./retention.md). There is no special category data. Do not
  put any in notes, support messages or the reason boxes.
- **Who sees it:** LifeSmart staff whose access level allows it, and an organisation's own owners
  and admins for their people. Every look at an account by staff ("View as") is in the audit log.
- **Who else handles it:** listed at the end of the retention schedule. Passwords are checked
  against Have I Been Pwned using five characters of a scrambled copy, which identifies nobody.
- **How it is protected:** two-step sign-in for staff, encryption in transit and of stored secrets,
  hashed passwords, a sealed audit log, encrypted backups. See
  [backups](../infrastructure/backups.md) and [replacing secrets](../infrastructure/secret-rotation.md).

## Decisions still open

1. Who is responsible for data protection, and the address schools should write to.
2. LifeSmart's registration number with the ICO, for the privacy policy.
3. How long to keep the account of somebody who has left. The setting is in Admin, System. It is off,
   so accounts are kept until a person deletes them.
4. Where Resend and Google keep the data, and which transfer agreement covers each.
5. Whether pupils under 13 sign in themselves. If so, the Children's Code applies in full.
