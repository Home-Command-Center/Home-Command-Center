# Security policy

Home Command Center stores a family's calendars, children's information and
private notes. We take security reports seriously.

## Supported versions

The project is an early prototype (v0.x). Only the latest release on the
`main` branch receives security fixes.

| Version        | Supported |
| -------------- | --------- |
| Latest `main`  | Yes       |
| Older 0.x tags | No        |

## Reporting a vulnerability

**Please do not open a public issue for security problems.**

Report privately through GitHub: go to the repository's **Security** tab and
choose **Report a vulnerability**. If you can't use GitHub, email
`homecommandcenter-github [at] gobinath [dot] com` with the subject "Security". Please include:

- what an attacker could do, and what access they need (LAN, a household
  account, a child account, server access)
- steps to reproduce, or a proof of concept
- the version or commit you tested, and your deployment (Docker, reverse
  proxy, HTTPS or not)

What to expect:

- an acknowledgement within **7 days**
- an assessment and planned fix timeline within **30 days**
- credit in the release notes, if you want it

Please give us reasonable time to fix the issue before disclosing it publicly.

## Scope

In scope:

- authentication, sessions, PINs and the wall-display mode
- access control between members and roles (admin, adult, child)
- private notes and lists, and the encrypted vault
- calendar credential storage and OAuth flows
- offline storage, backups and restore
- the Docker images and default configuration

Known limitations (documented, not vulnerabilities on their own):

- **Server operators are trusted.** Someone who controls the server can change
  the app's code and capture a vault password when it is typed. The vault
  protects stored data and backups, not against a malicious operator.
- **Private notes and lists** are protected by access control, not
  encryption. They are readable in the database and in backups.
- **Plain HTTP on a LAN** gives no transport encryption. Use HTTPS for any
  device other than `localhost`.
- **Brute-forcing a PIN offline** is feasible if the database is stolen. PINs
  protect the wall display, not the stored data.
- **Children with only a PIN** are shown by name and picture on the sign-in page,
  and their PIN works from any device that can open it. Wrong PINs lead to longer
  and longer waits. An admin can turn this off under Household.

## For people running it

- Put the app behind HTTPS and set `COOKIE_SECURE=true`.
- Don't expose PostgreSQL or the Docker socket.
- Keep `.env` and `TOKEN_ENCRYPTION_KEY` out of backups and out of version
  control (`chmod 600 .env`).
- Treat database backups as sensitive: they contain private notes and lists.
- Keep the container image up to date.

See [docs/OPERATIONS.md](docs/OPERATIONS.md) for details.
