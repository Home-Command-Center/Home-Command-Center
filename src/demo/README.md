# Browser demo

The demo is online at <https://home-command-center.github.io/Home-Command-Center/>. GitHub
publishes it from `main` after every check has passed.

The demo is a separate static build. From the repository root, run:

```sh
npm install
npx vite build --config src/demo/vite.config.ts
```

Serve `dist-demo/` as a static site. It works at the root of a site or below a folder, but give it a different origin from a real household. Opening its root page shows the **Demo** label and the sample household, already signed in as Jane. After signing out, use `jane@example.test` with any password; any 6-digit PIN works on the wall screens. Dates and times use the time zone of the browser. Changes stay in this browser under `hcc-demo-v5`; **Reset demo** clears that key and reloads the sample household. The build does not make API requests and does not use the normal app's offline storage keys. The ordinary `npm run build` produces `dist/` without the demo entry.

The demo simulates household edits, wall modes, routines, rewards, habits, calendars, members and an encrypted private space. Connected calendar refresh is local only. Provider sign-in, real backups, account recovery and setup are unavailable in the demo; those actions show “Not available in the demo.”

## Request coverage

The handlers were checked against the `request()` calls in `src/`:

| Caller area                 | Demo routes                                                                                                                                                                                   |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in and startup         | `/status`, `/bootstrap`, `/login`, `/logout`, `/join`, `/invitations`, `/reauth`                                                                                                              |
| Wall display                | `/display`, `/display/mode`, `/unlock`, `/display/lists/:id`                                                                                                                                  |
| Household and settings      | `/members`, `/members/:id`, `/members/:id/avatar`, `/pin`, `/password`, `/admin/members`, `/preferences`, `/household`, `/export`, `/sessions`, `/providers`, `/weather`, `/weather/location` |
| Tasks and rewards           | `/resources`, `/resources/:id`, `/resources/:id/complete`, `/resources/:id/progress`, `/resources/:id/redeem`, `/redemptions/:id`, `/stars`                                                   |
| Habits and achievements     | `/habits`, `/habits/:id`, `/achievements`, `/achievements/:id`                                                                                                                                |
| Calendars and private space | `/calendars`, `/calendars/refresh`, `/calendars/:id`, `/vault`                                                                                                                                |

The sample has no external accounts, backup server or setup flow. Requests for provider authorization, CalDAV connection, account recovery, backup changes, setup, session revocation and imported event edits return the demo error. Unknown paths do the same.
