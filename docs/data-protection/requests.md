# Requests from people

The law gives one month from the day somebody asks, however they ask. A phone call counts.

## First: whose data is it?

If a school or business gave them the account, that organisation decides. Pass the request on to its
owner the same day, say so to the person, and do what the organisation asks. If they signed up by
themselves, we decide.

## Check it is really them

- They can sign in: point them to **Privacy**. They have to prove who they are again there, so
  nothing else is needed.
- They cannot: ask them to write from the address on the account. If they have lost that too, follow
  the steps for getting back in before you send or delete anything.
- Somebody is asking for a child or for another person: ask for proof that they may.

## "Send me my data"

- **They do it:** Privacy, Your data: a page to read, a file for another service, or a link by email
  that works for 24 hours.
- **We do it:** Admin, People, the person, the menu, **Download their data**. An admin or owner has to,
  and it is written to the audit log.

The file from Admin also has `checkBeforeSending`: notes and labels from staff. Read them, take out
anything about somebody else, then send the file. Do not send it to an address you have not checked.

What they did inside an app is in that app. Ask each app they used, which is listed under
`connectedApps`.

## "Delete me"

- **They do it:** Privacy, Delete account. The only owner of an organisation has to hand it over first.
  They are signed out at once, and the account goes after 7 days. Until then they can keep it from the
  link we email them, or by signing in. **Admin, Data requests** lists who is waiting, and says why when
  an account could not be deleted. Only stop one there when its owner told you to.
- **We do it:** Admin, People, the person. **Disable** or **Offboard** first, then **Delete for good**.
  An admin or owner has to, and has to type the address and say who asked.

When we do it there is no wait. Once the account goes, every app they used is told (`user.deleted`), and each has to delete its
own copy. Check with each one that it did, until all of them do it by themselves.

These stay, and you should say so in the answer:

- the audit log, until its time is up
- that they agreed to a policy, by an id that leads nowhere
- their address on the list of addresses we must not write to, if it is on it
- their row in the school's own list, if the school still sends it to us
- backups, until they run out ([backups](../infrastructure/backups.md) says when). If a backup is
  ever restored, delete the account again. The audit log has the ids: look for `account.deleted`
  and `account.erased`.

## Other requests

- **"That is wrong":** they can change it in Profile. Staff can too.
- **"Stop using it":** disable the account and leave everything in it alone.
- **"Give it to another service":** the downloaded file is JSON, which other services can read.

## Write it down

Keep a list outside this system of who asked, when, for what, and when you answered. The audit log
shows what was done, but not that it was asked for on time.
