# Home Command Center

A self-hosted family command center for one household. It runs as a wall
display in the kitchen and works on everyone's phones and computers: shared
calendar, routines, chores, meals, lists, notes, stars and rewards, plus a
private encrypted space for each person.

> **Status: early prototype (v0.1).**

Stack: React + TypeScript, Node.js, PostgreSQL, Docker Compose · License:
[AGPL-3.0](LICENSE)

## Planned features

- **People:** one household, unlimited members, admin / adult / child roles,
  invitations, child PIN profiles, sign-in with email/password or Google.
- **Wall display:** a shared screen showing household content; each person
  unlocks their own view with a PIN, and it relocks automatically.
- **Calendars:** household events and reminders, plus each member's own
  Google, Microsoft, iCloud or Yahoo calendar (each person controls visibility
  and write access).
- **Routines, chores, stars and rewards:** step-by-step routines, recurring
  chores, stars awarded automatically, rewards set by adults and redeemed by
  kids.
- **Meals, lists and notes:** weekly meal plan, shopping and to-do lists,
  notes, each private or shared.
- **Private vault:** a mental-load space encrypted in the browser with its own
  password and a recovery key. Admins cannot read it.
- **Make it yours:** admins enable/disable modules; each person picks a theme
  and arranges widgets.
- **Works offline** as a PWA on trusted personal devices; shared changes sync
  when back online.

Full details: [docs/FEATURES.md](docs/FEATURES.md).

## Quick start (Docker)

Requirements: Docker with Compose.

```sh
cp .env.example .env
chmod 600 .env
# Edit .env: set POSTGRES_PASSWORD to a long random value
docker compose up --build -d
docker compose logs app    # copy the one-time setup token
```

Open `http://localhost:8080` (or `http://<server-ip>:8080` from another
device), paste the setup token, and create the household and admin account.

**Use HTTPS for phones.** The vault, installing the app on a phone, and
notifications need a secure connection. Put the app behind an HTTPS reverse
proxy, then set `APP_ORIGIN`, `PUBLIC_URL` and `COOKIE_SECURE=true` in
`.env` and run `docker compose up -d` again. Plain HTTP is only fine on
`localhost`.

Data is stored in the `household-data` volume. `docker compose down` keeps it;
`docker compose down -v` **deletes it**.

## Configuration

| Variable                          | Required      | Purpose                                                                          |
| --------------------------------- | ------------- | -------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`               | yes           | Database password                                                                |
| `APP_PORT`                        | no            | Host port (default `8080`)                                                       |
| `APP_ORIGIN`, `PUBLIC_URL`        | for HTTPS     | Exact public origin, e.g. `https://home.example.com`                             |
| `COOKIE_SECURE`                   | for HTTPS     | `true` behind HTTPS only                                                         |
| `TOKEN_ENCRYPTION_KEY`            | for calendars | 32-byte base64 key that encrypts calendar credentials. **Back it up separately** |
| `GOOGLE_CLIENT_ID` / `_SECRET`    | optional      | Google sign-in and calendars                                                     |
| `MICROSOFT_CLIENT_ID` / `_SECRET` | optional      | Microsoft calendars                                                              |
| `CALDAV_ALLOWED_HOSTS`            | optional      | Extra trusted CalDAV hosts                                                       |

Calendar setup: [docs/CALENDARS.md](docs/CALENDARS.md). A guided setup wizard
that removes the need to edit `.env` by hand is planned:
[docs/SETUP_WIZARD.md](docs/SETUP_WIZARD.md).

## Backups and recovery

```sh
./scripts/backup.sh                       # writes backups/household-<time>.dump
RESTORE_CONFIRM=replace-household-database \
  ./scripts/restore.sh backups/household-<time>.dump
```

- Backups stay on this machine. Copy them somewhere else too, e.g. with your
  NAS's backup tool. Remote targets (S3, WebDAV, cloud drives) are on the
  roadmap.
- Backups do **not** include `.env` or `TOKEN_ENCRYPTION_KEY`. Store those
  separately and securely; without the key, calendars must be reconnected.
- A restore signs everyone out.
- Forgotten account password:
  `docker compose exec app node scripts/reset-password.mjs member@example.com`.
  This does **not** unlock a vault: only the vault password or its recovery
  key can, and losing both is permanent.

Upgrades, rollback and key handling: [docs/OPERATIONS.md](docs/OPERATIONS.md).

## Privacy model

- Private notes and lists are protected by account permissions; they are
  stored unencrypted in the database and backups.
- The vault is encrypted in the browser. The database and backups only hold
  ciphertext.
- Whoever runs the server could change the app's code to capture a vault
  password. The vault protects stored data, not against a hostile operator.
- Offline caching is opt-in per personal device and only holds household-shared
  data. Wall displays and PIN sessions never store data offline.

Security reports: see [SECURITY.md](SECURITY.md).

## Development

Node.js 24 and pnpm 11.

```sh
pnpm install --frozen-lockfile
docker compose up db -d
node scripts/dev-server.mjs     # API on :8080
pnpm dev                        # UI on :5173, proxies /api
```

If the host can't reach the container network directly:

```sh
docker compose -f compose.yaml -f compose.dev.yaml up db -d
PGHOST=127.0.0.1 PGPORT=55432 node scripts/dev-server.mjs
```

Checks:

```sh
pnpm test               # unit tests
pnpm test:integration   # needs PG* env vars for a dev database
pnpm test:docker        # Compose smoke test on port 8082
pnpm build
pnpm format:check
```

Integration tests use their own temporary schemas and clean up after
themselves.

## Contributing and roadmap

See [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/ROADMAP.md](docs/ROADMAP.md).
PostgreSQL on Docker is the only supported target today. Planned: setup wizard,
remote backups, SQLite and Supabase, hosted deployment, custom CSS themes,
multiple languages. Feature requests use the GitHub issue template.
