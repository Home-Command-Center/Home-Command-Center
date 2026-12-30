# Calendar integrations

The household calendar works without external credentials. Optional Google and Microsoft adapters include OAuth authorization-code flows with PKCE, encrypted token storage, token refresh, explicit calendar sharing, and event creation/update. Live provider accounts have not yet been validated. Provider payload, consent, retry and privacy paths have automated tests with mocked providers and PostgreSQL.

## Configure a deployment

Set `PUBLIC_URL` to the application's externally reachable HTTPS origin. Set `APP_ORIGIN` to the same value and `COOKIE_SECURE=true`. For a localhost development application, the exact local origin may be used if accepted by your provider's registered redirect settings.

Docker generates and persists the server token-encryption key on first boot.
Export it with `./scripts/export-secrets.sh /secure/path/deployment-secrets.json`
and protect that archive separately
from database dumps. Existing `.env` keys are preserved.

For a manually configured or non-Docker deployment, generate a 32-byte key:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Save it as `TOKEN_ENCRYPTION_KEY` in `.env`. Back up this key separately and securely. Changing or losing it requires reconnecting all providers. It has no role in personal vault decryption.

## Google

Create an OAuth web application, enable the Calendar API, configure the consent screen and authorized test users as required by your Google project. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

Register this exact redirect URI:

```text
https://YOUR_HOST/api/oauth/google/callback
```

Google sign-in uses verified Google email to locate an existing household account; invitations and first-run setup establish membership first. Calendar connection is a separate consent flow requesting calendar access. Each member connects their own Google account from Preferences.

## Microsoft

Register a web application supporting the intended personal/work accounts. Configure delegated `Calendars.ReadWrite`, `User.Read`, and offline access. Set `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET`.

Register:

```text
https://YOUR_HOST/api/oauth/microsoft/callback
```

## Visibility and delivery

Calendars default to private. The owner can share full details or only busy times. Allowing household writes is a separate per-calendar choice. A new local event writes into selected participants' writable calendars where consent permits it. If direct access is absent, an authorized writable calendar can send invitations to participants with email addresses. If no suitable sender exists, the local event remains saved and the UI reports that external delivery needs configuration.

Connected events refresh every five minutes and can also be refreshed through Preferences. The current window is 30 days back and 180 days forward, with provider result limits. Imported events are displayed read-only. They show the calendar's owner and any invited household member whose account email matches; people who declined are left out, and other invited addresses are not stored. An adult who can see the details can choose different people in the event's details. That choice stays in this app and covers every repeat of the event. A "busy only" calendar shows only its owner to others. Local event updates propagate to their recorded external copies. Deleting a local event cancels its recorded external copies before archiving it. If write permission has been revoked or cancellation fails, the local item remains so the failure can be resolved. Delivery retries after reconnecting, pagination, recurring-series editing and full bidirectional reconciliation are still tracked work.

## Other providers

The CalDAV adapter supports discovery, permission-aware reads, and local-event creation/update/cancellation. Use the iCloud or Yahoo preset and an app-specific password. A configured `TOKEN_ENCRYPTION_KEY` is required. Connections have not been tested against live accounts yet; Yahoo compatibility depends on the account's current CalDAV authentication support.

The transport permits iCloud's canonical CalDAV hosts and Yahoo's CalDAV host. Administrators may allow additional exact hostnames with `CALDAV_ALLOWED_HOSTS`. The protocol adapter can use these hosts through its API; a custom-server form is still planned. Redirects to unrelated hosts, embedded URL credentials, non-HTTPS endpoints and XML entity declarations are rejected. Server-side expansion is required for recurring-event reads. Providers that omit explicit write privileges are treated as read-only.

CalDAV direct writes do not imply invitation delivery. Fallback invitations currently require an authorized Google/Microsoft sender; standalone CalDAV scheduling/outbox support is still planned.

## Primary references

- [Google event insertion and attendee notifications](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert)
- [Google calendar access roles](https://developers.google.com/workspace/calendar/api/v3/reference/calendarList)
- [Microsoft event creation and delegated permissions](https://learn.microsoft.com/en-us/graph/api/calendar-post-events?view=graph-rest-1.0)
- [Microsoft expanded calendar views](https://learn.microsoft.com/en-us/graph/api/user-list-events?view=graph-rest-1.0)

- [CalDAV client and transport interfaces](https://tsdav.vercel.app/client/)
- [CalDAV expanded event queries](https://tsdav.vercel.app/caldav/fetchcalendarobjects/)
