# Roadmap

## Vision

A calm, private command center for a family's home: one screen on the wall
that tells everyone what's happening today, and the same information on every
phone. Families run it on their own hardware, so their calendars, routines
and private thoughts stay with them.

## Principles

1. **Self-hosted first.** It must run well on a NAS or home server with one
   `docker compose up`. Hosted options come later and must not weaken this.
2. **Privacy by default.** Private means private, including from admins.
   Anything we can't protect, we say so plainly.
3. **Built for the whole family.** It has to work for kids at a wall display
   as well as for adults on phones: big touch targets, simple words, no
   competition between siblings.
4. **Reliable before broad.** A feature counts as done when it has
   acceptance criteria and tests, not when it first appears in the UI.
5. **Open and extensible.** Clear interfaces for databases, calendar
   providers, backup targets and themes, so contributors can add their own.

## Where we are

**v0.1: early prototype.** All core modules exist and are covered by
automated tests. It is not yet recommended for everyday family use. See
[FEATURES.md](FEATURES.md) for what each module does today.

---

## Milestones

Each milestone lists its acceptance criteria. Items are checked off when they
are implemented **and** verified. The roadmap is reviewed at every release,
and items may move between milestones.

### v0.1 · Foundation

Checked items below describe committed, verified backend, client, UI and Docker
foundations. Full release acceptance remains open; feature release statuses in
FEATURES.md remain Planned.

- [x] Project scaffold, dependency lockfile and contributor/security guidelines
- [x] Local pre-commit secret scanner and hook installation

- [x] Household/account APIs for admin/adult/child roles, invitations and child
      PIN profiles
- [x] Email/password and Google sign-in API flows (Google responses mocked)
- [x] Household APIs for calendar, routines, chores, meals, lists, notes,
      rewards and opaque encrypted-vault envelopes
- [x] Module UI, editors and client-side integration; browser checks for
      routine persistence, stale-list drafts and responsive phone layout
- [x] Server-side automatic stars, adult-configured rewards and locked
      redemption transactions
- [x] Browser-side vault encryption and user-held recovery key (format 1),
      with wrong-key, tamper, recovery and large-content regression tests
- [x] Vault create/unlock/save/recovery component with manual locking,
      cancellation of stale async results and simulated tab-hide checks
- [x] Verify vault plaintext and recovery keys stay out of trusted shared-data
      caching with a disposable browser household
- [x] Document vault recovery, storage format and protection limits in
      [VAULT.md](VAULT.md)
- [x] Vault navigation integration
- [ ] Real idle/mobile checks and multi-device vault conflict/recovery UX
      acceptance
- [x] Personal-preference and household-module configuration APIs
- [x] Theme styles, widget layout and module-control UI
- [x] PWA manifest and shell, integrated with opt-in shared-data storage
- [x] PostgreSQL household schema and checksummed, versioned migrations
- [x] Docker Compose packaging and backup/restore scripts; isolated smoke
      verifies fresh setup, restart persistence and dump/restore auth invalidation
- [x] Server-issued setup-token generation, hashed storage, rotation and validation
- [x] Separate server-side wall-display and PIN sessions, with persistent display
      login and fallback after PIN expiry
- [x] Setup endpoint integration, token consumption and account/invitation flows
- [x] Server-side permission guards and password step-up for PIN sessions
- [x] Wire authentication, display sessions and sensitive-action guards into API
      endpoints
- [x] Per-member PIN lockout stored in the database
- [x] Backend routes to remove/restore member access and revoke sessions
- [x] Google/Microsoft OAuth adapter code with state/PKCE and display-session
      binding tested against mocked providers
- [x] Calendar credential encryption using a separate server key
- [x] CalDAV transport, discovery and permission-aware reads/writes tested
      against mocks for the iCloud/Yahoo adapter
- [x] Consent-aware provider delivery, recorded write identifiers, sequential
      retry handling and cancellation tested with mocked providers
- [x] Calendar adapter API routes, visibility filtering and scheduled-refresh
      startup in the HTTP server
- [x] Calendar connection and visibility-control UI (live providers unverified)
- [x] Child completions limited to today/yesterday in the household time zone
- [x] Typed request client with same-origin JSON requests, structured errors
      and a single shared password-confirmation flow with bounded retry
- [x] Opt-in client cache and queues limited to household-shared data on
      personal sessions; private note/list content excluded
- [x] PIN/display sessions cannot enable persistent offline storage; account
      switches and sign-out clear cached data and owner-scoped queues
- [x] Remove legacy plaintext offline storage; keep recoverable drafts in
      memory and expose them only to their authenticated owner
- [x] Serialize shared offline replay, remove acknowledged drafts and retain
      conflicting drafts with errors for review/export
- [x] Wire offline controls, conflict handling and draft export into the UI
- [x] Desktop browser acceptance for trusted shared-data offline reload and
      list replay after reconnect; private note fixture absent from storage
- [ ] Complete multi-device offline conflict/export acceptance
- [x] API regression coverage for permissions, conflicts, private exports,
      routine progress, duplicate awards, redemption locking and HTTP guards
- [x] Reproducible local verification: 34 unit tests, 18 isolated PostgreSQL
      integration tests, TypeScript/build, secret scan and Docker smoke
- [x] Service-worker regression checks for complete initial asset caching,
      failed-install rollback, cache ownership and API exclusion

### v0.2 · Dependable home release

Goal: safe for a real family to use every day on a home server.

- [ ] Shared screens clear personal data on lock, timeout and profile switch,
      including after the server has expired the session
- [x] Desktop browser checks for adult PIN/password step-up, stale-list
      conflict handling, shared offline replay and routine progress
- [ ] Remaining browser acceptance: child PIN privacy, actual idle timeout,
      revocation, offline conflict export and backdate rejection
- [x] PWA shell renders after a fresh install and offline reload in a
      desktop browser; initial JavaScript and CSS assets are precached
- [ ] Tested over HTTPS from a real phone; HTTPS setup guide for Caddy,
      Traefik and Tailscale
- [ ] Wall-display check on real hardware: readable from across the room,
      touch targets, inactivity relock
- [ ] Previous-version rollback rehearsed (restore + prior image)
- [ ] CI runs on GitHub: format, build, unit, PostgreSQL and Docker tests
- [ ] Independent security review of authentication, PIN/display sessions,
      the vault and calendar credential storage

### v0.3 · Easy setup and backups

Goal: anyone can install it without editing config files.

- [ ] `docker compose up` works without a `.env`; secrets are generated on
      first boot
- [ ] Guided setup wizard (environment check, address/HTTPS, household,
      admin, modules, people, calendars, wall display, backups) that can be
      resumed part-way
- [ ] Admin → Settings for everything the wizard configures
- [ ] Scheduled local backups with retention, manifests and status in Admin
- [x] Clear guidance for keeping secrets apart from backups, including
      provider-key escrow, lost-key behavior and owner-held vault recovery

### v0.4 · Calendars you can rely on

- [x] Focused adapter unit and PostgreSQL tests with synthetic accounts and
      mocked provider responses; these do not establish live compatibility
- [ ] Validated with real Google, Microsoft, iCloud and Yahoo accounts
- [ ] Recurring events: display, and editing single instances or the whole
      series
- [ ] Two-way sync that handles remote edits and deletes
- [ ] Pagination for large calendars; visible retry for failed writes
- [ ] Invitations sent from CalDAV accounts (scheduling outbox)
- [ ] Sign in with Apple

### v0.5 · Wall display and notifications

- [ ] Background push notifications for reminders (Web Push)
- [ ] Night/sleep mode and screen-burn protection for always-on displays
- [ ] Dedicated kid view: picture-first chores and routines
- [ ] Richer routine schedules (weekdays only, specific days, times)
- [ ] Sharing a note or list with specific members, not only all or nobody
- [ ] Accessibility pass with screen readers and keyboard-only use

### v1.0 · Stable

- [ ] All v0.2–v0.5 criteria met
- [ ] Upgrade path from every 0.x release tested
- [ ] Vault format v2 reviewed (bound to owner and version), with a
      child-friendly recovery flow
- [ ] Documentation complete for installing, operating and contributing

---

## Later

Ideas we intend to support, roughly in priority order. Not scheduled yet.

- **Remote backup targets**, encrypted before upload: S3-compatible, WebDAV,
  SFTP, Dropbox, Google Drive, OneDrive
- **More databases:** SQLite (single container) and Supabase
- **Hosted deployment:** Vercel / Cloudflare with Supabase
- **Custom themes:** admin CSS upload and installable theme packages
- **Multiple languages**
- **Vault on trusted devices while offline**
- **Email (SMTP)** for invitations and notifications
- **Import** from other family organizer apps

## Not planned

- Multiple households in one installation
- Ads, tracking or any telemetry by default
- Competitive leaderboards between children

---

## Shaping the roadmap

- **Suggest a feature:** open an issue with the _Feature request_ template.
  Describe the household problem first, then the idea.
- **Pick something up:** comment on an issue or open a draft PR. Unchecked
  items above are open for contributors.
- **Changes to this file** go through a pull request like any other change.
  Moving an item between milestones should give a reason.
