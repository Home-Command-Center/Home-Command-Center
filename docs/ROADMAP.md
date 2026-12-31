# Roadmap

## Vision

A private command center for one household: a shared view on the wall and the same
family plans on phones and computers. Families can run it on their own hardware.

This is the product and release overview. What each feature does is in
[FEATURES.md](FEATURES.md).

## Where we are

The source code is public so you can read it, try it and help. It is an early
version and there is no stable release yet. Everything for v0.1 is built. v0.2, the
first release meant for everyday use, is waiting on two gates: a real phone and
wall-display check, and an independent security review. Automatic checks (CI) run on
GitHub and must pass before a change is merged. Several later features are already built, as marked below.

## How to contribute to the roadmap

- **To build something:** open or comment on an issue first, so the approach and
  what counts as done are agreed.
- **To propose something:** open a feature request describing the household
  problem first.
- **Release gates:** real-device, live-provider and security-review checks can't be
  passed from code or simulation alone.

## Principles

- Self-hosted first: Docker Compose and PostgreSQL before hosted alternatives.
- Privacy by default, with honest limits for shared devices and server operators.
- Readable, usable family views on wall displays, phones and computers.
- Reliability and verified release gates before adding breadth.
- Extensible calendar providers, database adapters and themes.

## Release goals

| Release                        | Goal                                                                                                                          | Implementation track | Status                                                                |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | -------------------- | --------------------------------------------------------------------- |
| v0.1 · Foundation              | Household accounts, modules, restricted PIN/display sessions, private vault, shared-only offline storage and Docker packaging | M0                   | Built                                                                 |
| v0.2 · Dependable home release | Shared-screen privacy, conflict/revocation acceptance, HTTPS, real devices, rollback, CI and independent review               | M1                   | Next: 2 gates open                                                    |
| v0.3 · Easy setup and recovery | First-boot secrets, resumable setup, admin configuration, scheduled backups and account recovery                              | M2                   | Built, checks open                                                    |
| v0.4 · Reliable calendars      | Live provider validation, recurrence, remote edits/deletes, retry visibility and CalDAV invitations                           | M3                   | Connections built, not yet tried with real accounts; the rest planned |
| v0.5 · Everyday family use     | Night mode, child views, richer routines, selective sharing, accessibility, device modes, member pictures and emoji           | M4 and M10           | Mostly built, checks open                                             |
| v1.0 · Stable                  | Earlier release gates, reviewed vault evolution, tested upgrade paths and complete operating documentation                    | M5                   | Planned                                                               |

Release gates are not bypassed by work on later milestones. No release dates are
assigned.

## Easy setup

The setup direction covers environment/HTTPS checks, household and first admin,
modules, people, calendars, wall display, themes and backups. Users should be able
to resume setup and manage the same configuration afterward.

## Additional tracks

- **M6 · Theme templates and customisation.** A documented theme contract,
  several built-in templates and admin template controls. Layout behaviour is
  coordinated with device modes. The six built-in templates ship; the full token
  contract, admin-only CSS uploads and installable packages follow later.
  After v0.2, a separate choice of six design styles and six more palettes.
- **M7 · Website and demo.** The [browser-only demo](../src/demo/README.md) is built,
  with sample data and a reset option. It needs no accounts, server or database.
  It is [online on GitHub Pages](https://home-command-center.github.io/Home-Command-Center/).
  The [project website](https://home-command-center.github.io/) is online too, from its
  own repository.
- **M8 · Evidence-based achievement goals.** A first version is built. Separate from recurring chores:
  configurable class-test/term goals, percentages, explicit mark totals, ordered
  letters/levels (including 4/4+) and E/G/S (Exemplary/Good/Satisfactory). Preserve
  original grades without invented conversions. Private photo evidence needs
  adult review and duplicate-safe awards; optional local OCR assistance follows.
- **M9 · Personal habit tracking.** Built; real-device check open. Owned habits, suggestions requiring recipient
  acceptance, daily tracking and weekly/monthly boards, with optional sharing,
  history and explicit schedule/streak rules.
- **M10 · Device modes.** Built; real-hardware check open. Admin-locked Family Board and Calendar Display modes,
  full Family Hub access on phones/computers, a running today list and events
  involving multiple members.
- **M11 · Package tracker.** Adding packages by hand is built; the inbound API is
  planned. A shared list of expected deliveries with carrier,
  status and expected date, shown on the Hub and the Family Board. Packages can be
  added by hand or by an automation (such as a self-hosted n8n workflow that reads
  shipping emails) through a scoped inbound API.

## After v1.0

These are planned, but the stable release does not wait for them:

- **Background notifications.** Reminders that arrive while the app is closed.
  Reminders while the app is open already work.
- **Sign in with Apple.** Email and password, and Google, already work. Connecting an
  iCloud calendar is separate and stays part of v0.4.

## Later ideas

Remote backups encrypted before upload (S3-compatible, WebDAV, SFTP and cloud
drives); SQLite and Supabase; Vercel/Cloudflare hosting with Supabase; multiple
languages; trusted-device offline vault access; SMTP invitations/notifications;
imports from other family organizers.

## Out of scope

Multiple households in one installation; advertising, tracking or telemetry by
default; competitive leaderboards between children.

## Suggesting changes

Use the feature-request issue template to describe the household problem and
proposed behaviour. Discuss substantial scope changes before implementation.
Change this page only when release goals or product direction change.
