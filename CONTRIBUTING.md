# Contributing

Thanks for helping! By taking part you agree to the
[code of conduct](CODE_OF_CONDUCT.md). Security issues go through
[private reporting](SECURITY.md), not public issues.

Home Command Center currently targets one household and Docker with
PostgreSQL. Keep changes small, and describe any change to permissions,
encryption, synchronisation or stored data.

## Before you start

- Check [the roadmap](docs/ROADMAP.md) and open issues. For anything bigger
  than a small fix, open or comment on an issue first so the approach can be
  agreed before you write code.
- Feature requests: describe the household problem, the behaviour you expect
  and your deployment (NAS, Docker version, reverse proxy).

## Working locally

Follow the development setup in [README.md](README.md#development).

Rules for sensitive areas:

- **Calendars:** never report an external write as done when it was only
  saved locally. Keep remote identifiers for retries, respect each calendar
  owner's visibility and write consent, and keep provider credentials off the
  client. Test with mocked providers first; note live validation separately.
- **Privacy:** private notes/lists are protected by account permissions. Vault
  content must never reach the server in plaintext, be logged, be cached by the
  service worker, or appear in another user's export. Account recovery must
  never give an admin access to someone else's vault.
- **Data:** use isolated test schemas and synthetic data. Never use real
  household data in tests, issues or screenshots.

## Secret check

The pre-commit hook scans staged files for blocked filenames and common
credential patterns. It is installed automatically by `pnpm install`
(which sets `core.hooksPath` to `.githooks/`). It only runs on your computer and
does not scan the history; this check does not guarantee that all secrets are detected.

It blocks:

- files: `.env` (but not `.env.example`), database dumps, `backups/`, private
  keys, vault recovery keys, household exports, `secrets.json`
- content: private keys, cloud and OAuth tokens (AWS, Google, GitHub, Slack,
  Stripe and others), JWTs, database URLs with passwords, and real values for
  `TOKEN_ENCRYPTION_KEY`, `*_CLIENT_SECRET` and `SETUP_TOKEN`

Run it yourself with `pnpm check:secrets`. If it flags a false positive, add
`secret-scan:allow` at the end of that line and explain why in the PR. If it
caught a real secret, **rotate it**: removing it from a later commit doesn't
remove it from history. Don't bypass the hook with `--no-verify`.

## Branches

Work on a branch off `main`, named `<type>/<short-description>`:

```text
feat/setup-wizard
fix/pin-relock-after-expiry
docs/https-guide
```

Changes land through reviewed pull requests, not direct pushes to `main`. GitHub
runs the automatic checks on every pull request. Say in the pull request what else
you checked.

## Commit messages

We use [Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(<scope>): <summary>

<body: what changed and why, wrapped at 72 characters>

<footer: Fixes #123, BREAKING CHANGE: ...>
```

**Types**

| Type       | Use for                                 |
| ---------- | --------------------------------------- |
| `feat`     | A new feature visible to users          |
| `fix`      | A bug fix                               |
| `security` | A security fix or hardening             |
| `docs`     | Documentation only                      |
| `refactor` | Code change with no change in behaviour |
| `perf`     | Performance improvement                 |
| `test`     | Adding or fixing tests only             |
| `build`    | Docker, dependencies, build tooling     |
| `ci`       | GitHub Actions and other CI             |
| `chore`    | Maintenance that fits nowhere else      |

**Scopes** (optional, pick the closest): `auth`, `display`, `calendar`,
`routines`, `chores`, `rewards`, `meals`, `lists`, `notes`, `vault`,
`offline`, `themes`, `db`, `backup`, `setup`, `ui`, `api`.

**Rules**

- Summary in the imperative mood, lower case, no full stop, at most 72
  characters: `fix(display): keep wall session after PIN timeout`.
- One logical change per commit. Don't mix a refactor with a behaviour change.
- Each commit should build and pass tests on its own.
- Explain _why_ in the body when it isn't obvious from the summary.
- Mark breaking changes with `!` after the type (`feat(db)!: ...`) and a
  `BREAKING CHANGE:` footer explaining how to upgrade.
- Reference issues in the footer: `Fixes #42` or `Refs #42`.
- Never commit `.env` files, credentials, database dumps, recovery keys or
  household exports.

**Examples**

```text
feat(rewards): let adults mark a redemption as fulfilled

fix(auth)!: require password step-up for role changes

PIN sessions could change member roles. Role changes now need a
password confirmed within the last five minutes.

BREAKING CHANGE: API clients must call /api/reauth before PATCH /api/members/:id.
Fixes #57
```

## Pull requests

1. **Keep it focused.** One feature or fix per PR. Aim for under ~400 changed
   lines; split larger work into a series of PRs.
2. **Fill in the template.** It asks what changed, why, and how you verified
   it.
3. **Title** follows the commit format, e.g.
   `feat(calendar): show recurring events`. It becomes the squash-commit
   message.
4. **Run the checks** before asking for review:
   - always: `pnpm test`, `pnpm build`, `pnpm format:check`
   - permissions, stars/rewards or stored data: `pnpm test:integration`
   - Docker, migrations or backups: `pnpm test:docker`
5. **Tests are required** for bug fixes (a test that fails without the fix)
   and new behaviour.
6. **Screenshots** for UI changes: wall display, phone and desktop where
   relevant.
7. **Schema changes** come as a new numbered migration. Never edit an applied
   migration. Describe upgrade and backup impact.
8. **Docs:** update the README or `docs/` when behaviour or configuration
   changes. Markdown files are ignored by default; add a new one to the list in
   `.gitignore`.
9. **Draft PRs** are welcome for early feedback; mark them ready when the
   checklist is done.

### Review and merging

- A maintainer reviews every pull request, and the automatic checks must pass
  before merging.
- Changes to authentication, sessions, the vault, permissions or credential
  storage get a closer review, from a second person where possible.
- Reply to every review comment, either with a change or an explanation;
  the reviewer resolves the thread.
- PRs are **squash-merged**, so the PR title must be a good commit message.
- Keep your branch up to date by rebasing on `main`; avoid merge commits in
  PR branches.
- Stale PRs (no activity for 30 days) may be closed; they can be reopened
  anytime.

## Licence

The project uses [AGPL-3.0](LICENSE). By contributing, you agree that your
contributions are licensed under it.
