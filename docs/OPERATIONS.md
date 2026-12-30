# Docker operations

The dependable-release work targets one household on Docker Compose + PostgreSQL. The project is an early prototype; see [ROADMAP.md](ROADMAP.md) for what is still open before a stable release.

## First installation

1. A fresh installation needs no `.env`. A one-shot `secrets-init` service generates a strong database password and calendar token key in the `household-secrets` volume. For overrides, optionally copy `.env.example` to `.env` and restrict it with `chmod 600 .env`. Existing explicit credentials are imported and preserved; mismatches with persisted secrets fail instead of silently rotating keys. Never commit secret values.
2. Run `docker compose up --build -d` and check `docker compose ps`.
3. Read `docker compose logs app` locally. An unconfigured installation prints a random **first-run setup token**. Open the app and paste it on the first setup page, which also checks the address, HTTPS, clock and backup folder. The answers are kept, so you can close the page and carry on later; passwords are never kept. Treat the logs as sensitive until setup completes. A restart rotates an unused token; successful setup consumes it. Never expose the Docker socket or logs to household guests.
4. Setup asks for the household timezone and suggests the browser’s. It can be changed in Preferences; existing households default to UTC until changed. The server uses this setting for completion dates.

For remote phones, use the server's LAN address or a private VPN. For PWA, notifications and the vault, put the app behind an HTTPS reverse proxy, set `APP_ORIGIN` and `PUBLIC_URL` to that exact HTTPS origin, set `COOKIE_SECURE=true`, then recreate the app container. Do not enable Secure cookies for plain HTTP. Forward Host correctly; avoid exposing PostgreSQL or the Docker socket. LAN HTTP does not provide transport confidentiality.

For Caddy, Traefik and private Tailscale Serve configuration and troubleshooting,
see [HTTPS.md](HTTPS.md).

## Deployment secrets and recovery

Keep both `household-data` and `household-secrets` volumes. The app runs as UID
1000 with a read-only secrets mount; only the one-shot initializer writes it.
Generated values are not printed to startup logs or baked into images. These are
protected plaintext files in a Docker volume, not encrypted secret storage.
The database password authenticates app-to-database traffic; the separate calendar
key protects stored provider credentials. Neither unlocks a user's vault.

Run `./scripts/export-secrets.sh /secure/path/deployment-secrets.json` locally
to create a mode-600 archive at an explicit, non-existing destination. Use a
password manager or separately encrypted,
access-controlled storage, apart from database dumps. It contains the database
password and calendar key; it does not include OAuth client secrets from `.env`,
user vault passwords or recovery keys. Preserve protected `.env` configuration
separately when applicable.

On a new machine, restore matching configuration and import the archive into a
fresh secrets volume **before** starting the database and app:

```sh
docker compose run --rm --no-deps -T secrets-init --import < /secure/deployment-secrets.json
docker compose up --build -d
```

Then restore the matching database dump as described below. If `.env` provides
credentials, they must match the archive (or be left unset to use the persisted
files). Import is non-destructive: an existing different value is rejected.
Do not remove or overwrite the live secrets volume to force an import.

Losing the secrets volume while retaining an existing database is not a password
reset: newly generated credentials cannot authenticate to that database. Stop and
restore its original credentials; do not delete household data to fix a login
error. Losing the calendar key requires reconnecting calendar providers. Rotation
and automatic recovery of lost secrets are not implemented. Use the operator
account-reset command for forgotten _account_ passwords, independently of these
credentials and each user's vault recovery.

## Wall displays and devices

A wall display has its own 30-day server session. A PIN unlock adds a separate profile session, limited to 15 minutes, without replacing the display login. Five minutes of inactivity (30 seconds after finishing a chore or routine) or hiding the tab clears personal UI state and relocks. The browser clears the profile at its known server deadline, even offline. The server rejects revoked sessions immediately; an already-open foreground UI discovers revocation on its next refresh (normally within 30 seconds). An offline device cannot learn about remote revocation until reconnecting. Password confirmation grants sensitive access for five minutes; locking clears it. The vault still needs its own password.

Preferences lets a password-authenticated member revoke their sessions; an administrator can revoke household sessions and remove or restore a member's access. Removing access preserves owned content and encrypted vaults, but disconnects calendar credentials and cancels unused invitations created by that member. Restoration requires a new login and reconnecting calendars. This is access removal, not data erasure.

Only a personal account session can enable shared-data offline storage. Private notes/lists, vaults and credentials are excluded. Shared browser data is still readable by someone with access to that browser profile. Lock/sign-out/account changes clear the cache and queues. When upgrading from a build that stored data offline in the older format, that storage is deleted; any drafts belonging to the signed-in member can be exported from Preferences until the page is closed.

## Backups and calendar key escrow

Run `./scripts/backup.sh`. It creates a PostgreSQL custom-format dump in ignored `backups/`, with restrictive permissions. The dump includes every schema in the household database; keep development/test databases separate when scheduling production backups. A dump contains private notes/lists in plaintext and provider credentials encrypted with `TOKEN_ENCRYPTION_KEY`; vault payloads remain encrypted. Protect backups as sensitive household data. Copy backups to secure off-device storage.

### Scheduled backups

An admin chooses the schedule (every day or week, and the hour in the household timezone) and how many to keep under **Preferences → Backups**, or during setup. **Back up now** makes one straight away. Backups go to the `household-backups` volume, or to a folder of the host when `BACKUP_PATH` is set. That folder must exist and be writable by user 1000.

- Each backup is a dump plus a `.json` manifest with its size, SHA-256, app version and database version. The app reads the finished file back before it counts as a backup.
- After a good backup, the oldest ones over the limit are deleted. Only files with a manifest from this household are ever deleted, so your own files and `scripts/backup.sh` dumps are safe.
- A failed backup is retried every hour, keeps the earlier backups, and shows a message to admins on the Overview and in Preferences. So does a schedule with no new backup for two days (nine for weekly).
- A backup missed while the server was off is made after it starts again.
- They are on the same machine: they do not survive a failed disk, theft or fire.

To copy one out of the volume, with the name shown in Preferences:

```sh
docker compose cp app:/backups/household-ID-TIMESTAMP.dump backups/
```

Then compare its SHA-256 with the manifest and restore it as described below. After updating from a version without scheduled backups, rebuild and recreate the app container, so that it has the backup tools and the volume.

**The dump deliberately does not include the secrets volume, `.env` or `TOKEN_ENCRYPTION_KEY`.** Keep a separate secure copy of the exact provider key in a password manager or separately encrypted recovery archive, with access restricted to operators. Do not put an unencrypted key next to database dumps: possession of both decrypts calendar credentials. Record which key belongs to which backup generation. Do not rotate the value by editing `.env` while active connections exist; credential re-encryption is not implemented.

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

For a lost account password, first try a saved recovery code or an admin's reset link ([ACCOUNT_RECOVERY.md](ACCOUNT_RECOVERY.md)). If neither is possible, run the interactive `docker compose exec app node scripts/reset-password.mjs member@example.com`. This invalidates that member's account sessions, registered displays and pending OAuth flows, without changing the vault password. It does not restore disabled access.
