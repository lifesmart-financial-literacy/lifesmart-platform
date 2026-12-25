# Impact assessment: LifeSmart Accounts

> **Draft.** A school does its own assessment. This gives it our side, and lists what we still have to do.

**Is one needed?** Yes for schools: children are involved, and there can be many of them.

**What happens to data:** a school adds people, they sign in, and the tools the school chose are told
who they are. An app gets a name, email address, organisation, role, groups and the tools they may
use. It gets only what it asked for when it was connected.

**Could less be used?** An account needs an address to sign in with and a name for a teacher to
recognise. Pictures, job titles and recovery contacts are optional. Old data is deleted every night.

| Risk                                     | What stops it                                                                                  | Left over                                  |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Somebody guesses or steals a password    | Limits on tries, known stolen passwords refused, two-step sign-in, a warning about new devices | Medium for pupils without two-step sign-in |
| Staff look at what they should not       | Access levels, a reason each time, a sealed audit log, regular access reviews                  | Low                                        |
| One school sees another's people         | Every page and query is limited to the organisation, and tests try to break that               | Low                                        |
| Somebody claims a school's domain        | The domain has to be proven first, and is checked again                                        | Low                                        |
| An account stays open after leaving      | The school's system closes it, leaving dates, reviews of people who have not signed in         | Low                                        |
| The database is lost                     | Encrypted daily backups, once they are [set up](../infrastructure/backups.md)                  | High until then                            |
| Deleted here but not in an app           | Apps are told by webhook                                                                       | Medium until every app listens             |
| A child does not understand what is held | Plain words under Privacy                                                                      | Medium. Nobody has tested it with pupils   |

**Still to do before approval:** the open decisions in [the overview](./README.md), backups turned on,
each app deleting when it is told, and somebody responsible for data protection signing this.
