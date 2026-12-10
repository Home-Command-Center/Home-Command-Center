# Features

Home Command Center is a self-hosted family hub for **one household**. It is
designed first for a shared **wall display** (kitchen tablet or touchscreen)
and also works on every member's phone and computer from the same server.

All features below are **Planned** for release. Prototype code and tests do
not indicate release availability. See the [roadmap](ROADMAP.md) for the
remaining acceptance criteria.

---

## 1. Household and people

**Status: Planned**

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
  - _Parent-managed:_ an adult creates the profile with a PIN; no email needed.
    Good for younger kids.
  - _Own account:_ older children accept an invitation and sign in with their
    own email/password.
- **Several admins:** the founding admin can promote other adults. The last
  admin can't be demoted or removed.
- **Removing someone:** an admin can remove a member's access and sign them
  out everywhere. Their content and vault are kept; removing access does not
  erase data.
- **Sign-in:** email + password, or Google. Apple and other providers are
  planned.

## 2. Wall display and PIN access

**Status: Planned** (real-device touch/readability testing still open)

- An adult turns any browser into a **wall display**. It stays signed in for
  30 days and shows only household-shared content: today's plan, the family
  calendar, routines, chores, meals, shared lists and stars.
- Anyone can tap their avatar and enter their **PIN (6–10 digits)** to open
  their personal view: private notes and lists, their own calendar, their
  routines.
- The personal view **relocks automatically** after 5 minutes without
  activity, when the screen is hidden, or after 15 minutes at most. It then
  returns to the shared display; the display itself stays signed in.
- A PIN only allows everyday actions. Admin actions (roles, invitations,
  accounts, PINs, sessions, calendar credentials, exports) ask for the
  account **password** again.
- Wrong PINs are counted per person and stored in the database, with longer
  and longer waits. A restart doesn't reset them, and one person's mistakes
  don't lock out others.
- The vault always needs its own password. A PIN never opens it.

## 3. Calendars and reminders

**Status: Planned** (connectors are built and tested against mocks; real
provider accounts not yet validated)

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
  are read-only here.
- Calendar credentials are stored encrypted on the server.
- **Reminders:** browser notifications while the app is open. Background push
  notifications are **planned**.

## 4. Routines

**Status: Planned**

- Adults create routines (e.g. "School morning", "Ready for bed") with 1–50
  simple steps, assigned to a person, repeating daily, weekly or once.
- Kids tick steps off one by one. Progress is saved and shows on every
  device.
- Finishing all steps awards the routine's stars **once**, even if two
  devices tap the last step at the same time.

## 5. Chores (house jobs)

**Status: Planned**

- Adults create chores with a star value (0–100), an optional assignee, and a
  repeat schedule (daily, weekly, once).
- A child completes their own chores; an adult can mark a chore done for a
  child.
- **Date rules:** children can only mark today or yesterday (household time
  zone, checked by the server), so changing a device's clock doesn't help.
  Adults can correct up to 31 days back.

## 6. Stars and rewards

**Status: Planned**

- Stars are awarded **automatically** when a routine or chore is completed.
- Adults set up rewards with a star cost (e.g. "Choose family movie, 20
  stars").
- Kids redeem rewards when they have enough stars. Redeeming needs a
  connection, and the balance can't go below zero, even with two devices
  redeeming at once.
- Adults mark a redemption as fulfilled once it's been given.
- Stars already earned are kept when a chore or routine is archived.

## 7. Meal planning

**Status: Planned**

- Adults plan meals by date, with optional recipe or preparation notes.
- Everyone sees the week's meals on the display.

## 8. Lists

**Status: Planned**

- Shopping lists, to-do lists and reminders, up to 500 items each.
- Each list is **private** (owner only) or **shared** with the household. The
  owner can change this later.
- Everyone, including children, can tick and edit shared lists.
- Shared lists can be edited offline on a trusted device and sync later.

## 9. Notes

**Status: Planned**

- Every member has their own notes, private by default, with the option to
  share with the household.
- Private notes are hidden from all other members, **including admins**, in
  the app and in exports. (They are stored unencrypted in the database; for
  content even the server shouldn't be able to read, use the vault.)

## 10. Private vault (mental-load space)

**Status: Planned** (independent crypto review and a more child-friendly
recovery flow still needed)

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

**Status: Planned** (theme packages and custom CSS planned)

- **Admin:** turn modules (calendar, routines, chores, meals, lists, rewards,
  notes, vault) on or off for the whole household.
- **Each person:** choose a theme (three built in) and show, hide and reorder
  their dashboard widgets.
- **Planned:** custom CSS upload (admin only) and installable theme packages.

## 12. Offline use and the phone app (PWA)

**Status: Planned** (offline reload on a fresh install and real-phone HTTPS
testing still open)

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

**Status: Planned** (scheduled backups and remote targets planned)

- **Personal export:** each member downloads their own data (shared items,
  their private items, stars, redemptions and their encrypted vault) as JSON.
- **Server backup:** `scripts/backup.sh` creates a full PostgreSQL dump;
  `scripts/restore.sh` restores it in one transaction and signs everyone out.
- **Account recovery:** the server operator can reset a member's password
  from the command line.
- **Planned:** setup wizard, scheduled local backups with retention, and
  encrypted remote backups to S3, WebDAV, SFTP, Dropbox, Google Drive or
  OneDrive.

## 14. Deployment

**Status: Planned** for Docker Compose + PostgreSQL

- Two containers: the app (UI + API, non-root) and PostgreSQL. Runs on a NAS,
  a home server or any Docker host.
- Database upgrades are applied as numbered, checksummed migrations on
  startup.
- HTTPS through your own reverse proxy (Caddy, Traefik, Nginx, Tailscale).
- **Planned:** setup wizard with no `.env` editing, SQLite (single
  container), Supabase, and hosted options (Vercel / Cloudflare).

## 15. Accessibility and languages

**Status: Planned**

- Built in now: keyboard access, labelled controls, readable contrast, large
  touch targets on the display.
- **Planned:** full assistive-technology testing, wall-distance readability
  checks, and multiple languages.

---

## Summary

| Area                                         | Status  |
| -------------------------------------------- | ------- |
| Household, roles, invitations                | Planned |
| Wall display + PIN                           | Planned |
| Calendars (Google, Microsoft, iCloud, Yahoo) | Planned |
| Reminders                                    | Planned |
| Routines, chores                             | Planned |
| Stars and rewards                            | Planned |
| Meals, lists, notes                          | Planned |
| Private vault                                | Planned |
| Themes, widgets, modules                     | Planned |
| Offline / PWA                                | Planned |
| Export, backup, restore                      | Planned |
| Setup wizard                                 | Planned |
| SQLite, Supabase, hosted                     | Planned |
| Multiple languages                           | Planned |
