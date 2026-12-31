# Features

Home Command Center is a self-hosted family hub for **one household**. It is
designed first for a shared **wall display** (kitchen tablet or touchscreen)
and also works on every member's phone and computer from the same server.

This is an early version, and there has been no stable release yet. Each section
says where the feature stands:

- **Built:** in the app now, with automated tests.
- **Built, checks open:** in the app now, but the check named beside it is not
  done yet.
- **Planned:** not in the app yet.

The [roadmap](ROADMAP.md) lists what must be finished before a stable release.

---

## 1. Household and people

**Status: Built**

One installation serves one household. There is no limit on the number of
members.

| Role      | Can do                                                                                                                             |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Admin** | Everything an adult can, plus choosing modules, inviting people, changing roles, removing access and revoking sessions             |
| **Adult** | Create and manage shared items, chores, routines, meals and rewards; manage children's PINs; redeem rewards on a child's behalf    |
| **Child** | See household items, complete their own routines and chores, edit shared lists, keep their own notes and vault, redeem their stars |

- **Invitations:** an admin creates a one-time link for an adult or a child
  (valid 7 days).
- **Two kinds of child profile:**
  - _PIN:_ an adult creates the profile with a PIN; no email needed. Good for
    younger kids. On the sign-in page of any device they tap their face under
    "Who's using it?" and enter the PIN.
  - _Password:_ older children sign in with an email and password, from an
    invitation or set by an adult, and keep the limits of a child.
  - An admin can change a child from one to the other. That signs the child out
    everywhere.
- **Faces on the sign-in page:** anyone who can open the address sees the names
  and pictures of children who only have a PIN, never of anyone else. An admin
  can turn this off under Household; PINs then work only on shared screens.
- **What someone can open:** an admin chooses the features at the invitation and
  can change them later from the person's menu in Household.
- **Several admins:** the founding admin can promote other adults. The last
  admin can't be demoted or removed.
- **Removing someone:** an admin can remove a member's access and sign them
  out everywhere. Their content and vault are kept; removing access does not
  erase data.
- **Sign-in:** email + password, or Google (not yet checked with a real Google
  account). Apple and other providers are planned.

## 2. Wall display and PIN access

**Status: Built, checks open** (touch and readability on real wall screens)

- An adult turns any browser into a **wall display**. It stays signed in for
  30 days and shows only household-shared content: today's plan, the family
  calendar, routines, chores, meals, shared lists and stars.
- Anyone can tap their avatar and enter their **PIN (6–10 digits)** to open
  their personal view: private notes and lists, their own calendar, their
  routines.
- Tapping a chore on the locked Family Board asks for a PIN, finishes the chore
  and stays on the board.
- The personal view **relocks automatically** after 5 minutes without
  activity, or 30 seconds once a chore or routine is finished; when the screen
  is hidden; or after 15 minutes at most. It then
  returns to the shared display; the display itself stays signed in.
- A PIN only allows everyday actions. Admin actions (roles, invitations,
  accounts, PINs, sessions, calendar credentials, exports) ask for the
  account **password** again.
- Wrong PINs are counted per person and stored in the database, with longer
  and longer waits. A restart doesn't reset them, and one person's mistakes
  don't lock out others.
- The vault always needs its own password. A PIN never opens it, and saving
  to it after a PIN unlock asks for the account password as well. A profile
  without an account password can save with its PIN.

**Night and screen protection** (built; real wall hardware still to be checked)

- An admin sets hours in Preferences → **Wall screens at night**. During them the
  Family Board and Calendar Display show only a dim clock that moves around.
- A touch or key wakes the screen for a minute and does nothing else. It stays
  locked, so no one's profile appears.
- By day the layout shifts by up to 3 pixels, so lines do not stay on one spot.
- A web page cannot turn the screen's light off; the device's own settings can.
- A PIN question left open for 2 minutes closes by itself.

## 3. Calendars and reminders

**Status: Built, checks open** (the connections to outside calendars are tested
against simulated services, not yet with real accounts)

- **Household calendar:** create events and reminders, choose participants,
  and view them by day, week or month.
- **Personal calendars:** every member links their own calendars:

  | Provider            | How it connects                         |
  | ------------------- | --------------------------------------- |
  | Google Calendar     | OAuth (needs your own Google OAuth app) |
  | Microsoft / Outlook | OAuth (needs your own Microsoft app)    |
  | iCloud              | CalDAV with an app-specific password    |
  | Yahoo               | CalDAV with an app-specific password    |

- **Each person decides** for each calendar whether the household sees full
  details, only "Busy", or nothing, and whether household events may be
  written into it.
- **Writing events to people's calendars:** when someone (including a child)
  creates an event and adds participants, it is written straight into each
  participant's calendar if they allowed household writes; otherwise an
  invitation is sent.
- Calendars refresh every 5 minutes. Events imported from external calendars
  are read-only here, apart from who they are for: family members invited to the
  event are shown, and an adult can choose other people.
- Calendar credentials are stored encrypted on the server.
- **Reminders:** browser notifications while the app is open. Background push
  notifications are **planned**.

Setup: [CALENDARS.md](CALENDARS.md).

## 4. Routines

**Status: Built**

- Adults create routines (e.g. "School morning", "Ready for bed") with 1–50
  simple steps, assigned to a person, repeating daily, on certain weekdays,
  weekly or once. Each step can have its own picture. See
  [Schedules](#schedules-for-routines-and-chores).
- Kids tick steps off one by one. Progress is saved and shows on every
  device.
- Finishing all steps awards the routine's stars **once**, even if two
  devices tap the last step at the same time.

## 5. Chores (house jobs)

**Status: Built**

- Adults create chores with a star value (0–100), an optional assignee, and a
  repeat schedule (daily, certain weekdays, weekly, once).
- A child completes their own chores; an adult can mark a chore done for a
  child.
- **Date rules:** children can only mark today or yesterday (household time
  zone, checked by the server), so changing a device's clock doesn't help.
  Adults can correct up to 31 days back.

### Schedules for routines and chores

| Repeats         | Finished for                    | Stars                  |
| --------------- | ------------------------------- | ---------------------- |
| Every day       | that household date             | once per date          |
| On certain days | that household date             | once per selected date |
| Every week      | the week, from Monday to Sunday | once per week          |
| One time        | for good                        | once                   |

Stars are counted per person: an item for "Anyone in the household" can be
finished by each person once.

- **Certain days:** pick one or more weekdays. On other days the item is not due:
  it is left out of the Overview, the Family Board and "x of y done". The Routines
  and Chores pages still show it, marked "Not today" with its days.
- The server refuses to finish an item, or tick a step, for a date that is not one
  of its days. The date rules above still apply.
- **Time:** an optional time of day on the household clock. It is shown on the
  cards and orders the today list. Finishing early or late that day is always
  allowed. A time skipped when the clocks go forward moves on by the skipped hour.
- **Never twice for one date:** every completion also keeps the household date it
  was for. A person gets stars for an item at most once for a date, whatever its
  schedule was then or is now. A weekly chore finished on Wednesday and changed to
  daily that day stays finished until Thursday.
- **Changing the schedule** applies from then on. Earlier stars and history stay,
  including those on days that are no longer selected. If the current period of the
  new schedule already has a completion, it stays finished: a daily chore done on
  Monday and then made weekly is done for that week. Done on Wednesday instead, it
  is due again on Thursday, as the week's own completion.
- **Changing the household time zone** changes which date is "today" from then on.
  Dates already saved do not move. A date that was finished stays finished if the
  new zone goes back to it; a different date can be finished as usual.
- Completions from before this feature get the best date known during the upgrade
  (migration 015). Nothing else about them changes.

## 6. Stars and rewards

**Status: Built**

- Stars are awarded **automatically** when a routine or chore is completed.
- Adults set up rewards with a star cost (e.g. "Choose family movie, 20
  stars").
- Kids redeem rewards when they have enough stars. Redeeming needs a
  connection, and the balance can't go below zero, even with two devices
  redeeming at once.
- Adults mark a redemption as fulfilled once it's been given.
- Stars already earned are kept when a chore or routine is archived.
- **School achievements:** adults set goals such as "Maths test, 90% or more,
  10 stars". A child sends a result, with a photo if they like, and an adult
  approves it or sends it back. Stars are given once, on approval.
- Marks and photos are private to the child and the adults. They never appear
  on wall displays or after a PIN unlock, and are never saved offline.

## 7. Meal planning

**Status: Built**

- Adults plan meals by date, with optional recipe or preparation notes.
- Everyone sees the week's meals on the display.

## 8. Lists

**Status: Built**

- Shopping lists, to-do lists and reminders, up to 500 items each.
- Each list is **private** (owner only) or **shared** with the household. The
  owner can change this later.
- Everyone, including children, can tick and edit shared lists.
- Shared lists can be edited offline on a trusted device and sync later.

## 9. Notes

**Status: Built**

- Every member has their own notes, private by default, with the option to
  share with the household.
- Private notes are hidden from all other members, **including admins**, in
  the app and in exports. An admin could still make a reset link and use it to
  sign in as that person, who is told about it
  ([how](ACCOUNT_RECOVERY.md)). (Notes are stored unencrypted in the database;
  for content even the server shouldn't be able to read, use the vault.)

## 10. Private vault (mental-load space)

**Status: Built, checks open** (independent security review; a more
child-friendly recovery flow is planned)

A personal space for things a person doesn't want anyone else to read,
including older children who want somewhere private to confide.

- Encrypted **in the browser** before it is saved. The server, the database
  and backups only ever hold encrypted data.
- Has its own **vault password** (at least 12 characters), separate from the
  account password and the PIN.
- **Recovery key:** created during setup, for the user to download and keep
  safe. It can reset a forgotten vault password.
- **Admins cannot open it.** Resetting someone's account password does not
  unlock their vault. Losing both the vault password and the recovery key
  means the contents are gone for good.
- Locks when the tab is hidden or after 5 minutes without activity.
- Needs HTTPS (or `localhost`) and an internet connection; it is never stored
  offline.
- **Limitation:** whoever runs the server could change the app's code to
  capture a vault password. The vault protects stored data and backups, not
  against a hostile server operator.

Technical: PBKDF2-SHA-256 (600,000 iterations) and AES-256-GCM; a random data
key wrapped separately by the password and by the recovery key.

## 11. Personalisation

**Status: Built**

- **Admin:** turn modules (calendar, routines, chores, meals, lists, rewards,
  notes, vault, habits, packages) on or off for the whole household, set the default theme and
  choose which themes other people may pick.
- **Each person:** choose a theme (six built in) and show, hide and reorder
  their dashboard widgets.
- **Planned:** custom CSS upload (admin only) and installable theme packages.

## 12. Offline use and the phone app (PWA)

**Status: Built, checks open** (offline use and HTTPS on real phones)

- Can be installed on phones and tablets as an app (needs HTTPS).
- **Trusted devices:** on a _personal_ device, a signed-in member can turn on
  offline access. It stores household-shared data only, never private notes,
  vault contents, credentials or passwords.
- Shared edits made offline wait in a queue and sync on reconnect. If someone
  else changed the same item meanwhile, the conflict is shown and the draft
  can be exported instead of being lost.
- Private edits, reward redemption and account changes need a connection.
- Wall displays and PIN sessions never store data offline. Locking or signing
  out clears the device's cache.

## 13. Data export, backup and recovery

**Status: Built**

- **Personal export:** each member downloads their own data (shared items,
  their private items, stars, redemptions and their encrypted vault) as JSON.
- **Server backup:** `scripts/backup.sh` creates a full PostgreSQL dump;
  `scripts/restore.sh` restores it in one transaction and signs everyone out.
- **Account recovery:** a person can save a recovery code, or an admin can make
  a reset link that works once, for one hour. The person sees who made it. The
  server operator can still reset a password from the command line. None of
  these opens the private vault. Rules: [ACCOUNT_RECOVERY.md](ACCOUNT_RECOVERY.md).
- **Scheduled backups:** an admin picks daily or weekly, the hour and how many
  to keep. Each backup is read back and gets a manifest; failures are retried
  every hour and shown to admins.
- **Setup wizard:** checks the server, then guides the first admin through the
  household, features, people, calendars, look and backups. It can be closed
  and continued, also after a restart.
- **Planned:** encrypted remote backups to S3, WebDAV, SFTP, Dropbox, Google
  Drive or OneDrive.

## 14. Deployment

**Status: Built** for Docker Compose + PostgreSQL

- Two containers: the app (UI + API, non-root) and PostgreSQL. Runs on a NAS,
  a home server or any Docker host.
- Database upgrades are applied as numbered, checksummed migrations on
  startup.
- HTTPS through your own reverse proxy (Caddy, Traefik, Nginx, Tailscale).
- **Planned:** SQLite (single
  container), Supabase, and hosted options (Vercel / Cloudflare).

## 15. Accessibility and languages

**Status: Partly built**

- Built in now: keyboard access, labelled controls, readable contrast, large
  touch targets on the display.
- **Planned:** full assistive-technology testing, wall-distance readability
  checks, and multiple languages.

## 16. Personal habits

**Status: Built, checks open** (real devices)

- **Yours alone.** Each person makes, changes, pauses and archives their own
  habits. Habits give no stars.
- **Private by default.** Nobody else can see a private habit, **including
  admins**. The owner can share one with the household: others then see it with
  all its days, earlier ones included, but can never change it. Paused habits
  stay visible while shared; archived ones do not.
- **Never on shared screens.** Habits need the person's own signed-in account.
  Wall displays, the Family Board, Calendar Display and PIN sessions get
  nothing, not even shared habits. They are not saved offline and do not appear
  on the Overview. A child who only has a PIN cannot use habits yet.
- **Suggestions.** An adult can suggest a habit to anyone with their own
  account; children cannot suggest. Nothing is tracked until the person says
  yes, starting that day. The sender can't change it, before or after, and sees
  only that a suggestion is still waiting, not the answer.
- **Schedule:** every day, chosen weekdays, or 1–6 times a week. Weeks start on
  Monday. A new schedule applies from today; earlier days stay as they were.
- **Checking in:** done or skipped, for today and yesterday (household time
  zone, checked by the server). It can be undone in the same two days. Days that
  are paused, not planned or before the start can't be checked in.
- **Missed days:** a planned day without a check-in, once it is over. Today is
  never missed.
- **Streaks in days:** every done day adds one and a missed day starts again
  from zero. Skipped, paused and unplanned days change nothing.
- **Streaks in weeks**, for a number of times a week: a week that reaches its
  goal adds one, at once. A week that ends without it starts again from zero,
  unless it was cut short: when a start, a pause or skipped days left fewer days
  than the goal, the week does not count either way. A goal changed during a
  week applies to that whole week.
- Changing between days and weeks starts the streak again. A check-in always
  stays, even if the day is paused or the schedule changes later.
- An archived habit keeps its history and can be brought back. The time in
  between counts as paused.
- **Boards:** a week or a month for each habit, in whole weeks.
- **Module:** new households have habits switched on. In an existing household
  they are off until an admin turns them on. Turning them off hides everything
  and deletes nothing, but days that pass meanwhile count as missed.
- The personal export holds the person's own habits with their history.

---

## 17. Packages

**Status: Built, checks open** (real devices)

- Anyone in the household can add a package by hand: what it is, who it is for,
  the carrier, tracking number and expected date.
- **Status:** ordered, shipped, out for delivery, delivered or problem. It is
  changed by hand. Nothing is looked up at a carrier and nothing is sent out.
- **Who sees it:** the household, chosen people or only the person who added it.
  A private package stays off shared screens, so a surprise stays a surprise.
- **Who changes it:** the person who added it, and adults for shared ones. Chosen
  people can be allowed to view or edit.
- **Today list and Family Board:** packages out for delivery, and those delivered
  that day. Tracking numbers are left out there.
- A delivered package stays on the list for two more days and then moves to
  "Delivered earlier". The server sets the date, in the household time zone.
- **Module:** new households have packages switched on. In an existing household
  they are off until an admin turns them on.

## 18. Picture view for children

**Status: Built, checks open** (real children and tablets)

- A child sees only their own chores and routines for today, and those for
  anyone, as large pictures with their stars. There are no adult controls.
- Tapping a routine step ticks it. Tapping a chore asks "Did you do it?" first,
  because a finished chore cannot be undone.
- It starts on for children who only have a PIN and off for others. **More** opens
  the normal pages, and **Big pictures** goes back. Preferences → **My jobs**
  changes how it starts.

## Summary

| Area                                       | Status             |
| ------------------------------------------ | ------------------ |
| Household, roles, invitations              | Built              |
| Wall display + PIN                         | Built, checks open |
| Household calendar                         | Built              |
| Google, Microsoft, iCloud, Yahoo calendars | Built, checks open |
| Reminders while the app is open            | Built              |
| Background push notifications              | Planned            |
| Routines, chores                           | Built              |
| Stars, rewards, school achievements        | Built              |
| Meals, lists, notes                        | Built              |
| Private vault                              | Built, checks open |
| Personal habits                            | Built, checks open |
| Packages, added by hand                    | Built, checks open |
| Picture view for children                  | Built, checks open |
| Themes, widgets, modules                   | Built              |
| Custom CSS and theme packages              | Planned            |
| Offline / PWA                              | Built, checks open |
| Export, backup, restore, account recovery  | Built              |
| Remote backups                             | Planned            |
| Setup wizard                               | Built              |
| SQLite, Supabase, hosted                   | Planned            |
| Multiple languages                         | Planned            |
