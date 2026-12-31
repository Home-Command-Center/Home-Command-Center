# Verification

Use Node 24 and the pinned pnpm version in package.json. Install with
`pnpm install --frozen-lockfile`.

- `pnpm verify`: secret scan, TypeScript, production build and all unit tests.
- `pnpm verify --integration`: additionally run PostgreSQL/API tests in a
  newly created disposable database, then drop only that database. Supply
  standard `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` and `PGDATABASE`
  environment variables for a development PostgreSQL role that can create
  databases. The runner does not load `.env`. Do not use production credentials.
- `pnpm verify --docker`: additionally run the container smoke test. First
  build the local image with `docker compose build app`. Docker must be running.
  The smoke test uses a uniquely named Compose project and fresh volume, with
  a generated password, then removes its own project and volume. Port 8082 must
  be free; set `SMOKE_PORT` to change it. Both flags can be combined.
- `pnpm format:check`: formatting check; generated output and secrets are ignored.

Integration tests cover PIN scope/expiry/lockout, account revocation, private
resource access, version conflicts, completion dates, duplicate awards,
redemption transactions, migrations, HTTP guards and mocked calendar providers.
Unit tests cover authentication primitives, vault tampering/recovery, shared-only
client caching and replay, and fresh-install service-worker asset caching.
The Docker smoke covers first-run setup, a non-root runtime, restart persistence,
PIN fallback, an isolated database dump/restore, restored-auth invalidation and
security headers. It does not replace an actual previous-image rollback rehearsal.

Manual browser checks use a disposable household/database, never a real family's
records. Check list conflicts preserve drafts, routine progress survives reload,
PIN locks clear personal views, password confirmation protects admin actions,
and a narrow viewport stays usable. For offline checks, clear only the test
origin's service worker/cache, install once online, then reload offline. The shell
should render even without trusted data; private data must not become persistent.
Check shared offline changes replay once after reconnecting and conflicting edits
remain available for review/export.

Desktop emulation does not establish real phone HTTPS/PWA installation or physical
wall-display readability/inactivity behavior. Live calendar credentials, actual
phone/wall hardware, independent security review and prior-image rollback remain
release gates in the [roadmap](ROADMAP.md). GitHub runs the formatting,
`verify --integration`, Docker smoke and first-boot checks on every pull request.
Run `pnpm verify` yourself first to find problems sooner.

`pnpm test:first-boot` checks a first installation using two disposable Compose projects on ports
8085/8086 (override `FIRST_BOOT_PORT` and `FIRST_BOOT_RESTORE_PORT` if needed).
Build `homedashboard-app:latest` first with `docker compose build app`. The test
uses no configured credentials, verifies persistence and secret export/import with
an isolated database restore, and removes only its own volumes afterward. The
host `.env` is fingerprinted to ensure the test does not modify it.
