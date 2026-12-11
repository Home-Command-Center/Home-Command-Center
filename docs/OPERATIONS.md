# Docker operations

The dependable-release work targets one household on Docker Compose + PostgreSQL. The project is an early prototype; see [ROADMAP.md](ROADMAP.md) for what is still open before a stable release.

## First installation

1. Copy `.env.example` to `.env`, generate a strong unique PostgreSQL password, and restrict `.env` permissions (`chmod 600 .env`). Never commit this file.
2. Run `docker compose up --build -d` and check `docker compose ps`.
3. Read `docker compose logs app` locally. An unconfigured installation prints a random **first-run setup token**. Paste it into the setup screen alongside the administrator details. Treat the logs as sensitive until setup completes. A restart rotates an unused token; successful setup consumes it. Never expose the Docker socket or logs to household guests.
4. Set the household timezone in Preferences. New setups detect the browser timezone; existing households default to UTC until changed. The server uses this setting for completion dates.

For remote phones, use the server's LAN address or a private VPN. For PWA, notifications and the vault, put the app behind an HTTPS reverse proxy, set `APP_ORIGIN` and `PUBLIC_URL` to that exact HTTPS origin, set `COOKIE_SECURE=true`, then recreate the app container. Do not enable Secure cookies for plain HTTP. Forward Host correctly; avoid exposing PostgreSQL or the Docker socket. LAN HTTP does not provide transport confidentiality.

## Wall displays and devices

A wall display has its own 30-day server session. A PIN unlock adds a separate profile session, limited to 15 minutes, without replacing the display login. Five minutes of inactivity or hiding the tab clears personal UI state and relocks. The browser clears the profile at its known server deadline, even offline. The server rejects revoked sessions immediately; an already-open foreground UI discovers revocation on its next refresh (normally within 30 seconds). An offline device cannot learn about remote revocation until reconnecting. Password confirmation grants sensitive access for five minutes; locking clears it. The vault still needs its own password.

Preferences lets a password-authenticated member revoke their sessions; an administrator can revoke household sessions and remove or restore a member's access. Removing access preserves owned content and encrypted vaults, but disconnects calendar credentials and cancels unused invitations created by that member. Restoration requires a new login and reconnecting calendars. This is access removal, not data erasure.

Only a personal account session can enable shared-data offline storage. Private notes/lists, vaults and credentials are excluded. Shared browser data is still readable by someone with access to that browser profile. Lock/sign-out/account changes clear the cache and queues. When upgrading from a build that stored data offline in the older format, that storage is deleted; any drafts belonging to the signed-in member can be exported from Preferences until the page is closed.

## Backups and calendar key escrow

Run `./scripts/backup.sh`. It creates a PostgreSQL custom-format dump in ignored `backups/`, with restrictive permissions. The dump includes every schema in the household database; keep development/test databases separate when scheduling production backups. A dump contains private notes/lists in plaintext and provider credentials encrypted with `TOKEN_ENCRYPTION_KEY`; vault payloads remain encrypted. Protect backups as sensitive household data. Schedule this command with your NAS scheduler, retain several known-good generations and copy them to secure off-device storage. The app does not yet manage schedules or retention.

**The dump deliberately does not include `.env` or `TOKEN_ENCRYPTION_KEY`.** Keep a separate secure copy of the exact provider key in a password manager or separately encrypted recovery archive, with access restricted to operators. Do not put an unencrypted key next to database dumps: possession of both decrypts calendar credentials. Record which key belongs to which backup generation. Do not rotate the value by editing `.env` while active connections exist; credential re-encryption is not implemented.

On a new machine, restore deployment settings and the original key separately before starting the app. Without it, provider refresh/write operations fail; a wrong key fails authenticated decryption. Existing imported events may remain visible but are stale. Inspect connection errors and server logs; do not interpret displayed events as proof of working sync. If the key is lost, disconnect and reconnect every provider. The database password, provider key and each user's vault recovery key serve different purposes. Restoring a vault requires its owner's vault password or recovery key; operators cannot recover it from the provider key.

## Upgrade, restore and rollback

1. Save a current dump and secure deployment configuration. Record the running app image ID. Avoid upgrading while offline drafts remain unsynced.
2. Build the intended version (`docker compose build app`), then recreate it (`docker compose up -d app`). Startup takes a database advisory lock and applies numbered, checksummed migrations transactionally, once. The initial migration adopts schemas created by pre-migration builds without erasing records. PIN sessions from those builds are invalidated because they have no display parent. Personal and registered display sessions are preserved where valid.
3. Check service health, sign-in, shared lists and a routine. Review migration/startup errors locally. Never edit an applied migration or delete its ledger entry; ship a new numbered migration.
4. Rehearse restores against an isolated PostgreSQL database, not the running household. Test records, roles, lists, progress and vault recovery with a test user.

To replace the household database, first take a new backup, then run:

```sh
RESTORE_CONFIRM=replace-household-database ./scripts/restore.sh backups/household-TIMESTAMP.dump
```

The script stops the app, restores atomically, clears all account/display sessions and pending OAuth/setup state, and restarts the app. Every device must sign in again. Calendar connections still require their original encryption key. A failed pg_restore transaction leaves the current database intact and restarts the existing app; cleanup/startup failures require operator attention.

Rollback is **restore plus the matching application image**, not an automatic down migration. Stop the app, restore the pre-upgrade backup, then start the recorded prior image. A newer database migration ledger is rejected by older application code. Do not run an old app against a newer schema or expect a code-only rollback to undo data migrations.

For a lost account password, run the interactive `docker compose exec app node scripts/reset-password.mjs member@example.com`. This invalidates that member's account sessions, registered displays and pending OAuth flows, without changing the vault password. It does not restore disabled access.
