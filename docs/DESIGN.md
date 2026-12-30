# Design

**Status:** Current reference · release plan in [ROADMAP.md](ROADMAP.md)

**What this covers.** This page is the reference for **layout, structure and
feel**: what sits where, in which order, and how it behaves. There are four
views: Family Board, Calendar Display, Family Hub on the web and Family Hub on
a phone. The theme templates own the colours (see [THEMES.md](THEMES.md)). If
this page and the app disagree, open an issue before changing either.

How Home Command Center looks and behaves. The goal is a home that feels warm
and a little playful, while staying tidy enough to read from across the room
and calm enough for adults to plan with every day.

## Principles

1. **People first.** Every item shows whose it is. Each member has a colour and a
   picture that follow them everywhere.
2. **Today first.** The most useful thing on any screen is what is happening
   now and next, not totals or statistics.
3. **Friendly, not childish.** Emoji and colour make it fun; layout and
   typography keep it tidy. No illustrated scenery, no office jargon
   ("workspace", KPI tiles).
4. **One design, many looks.** Components only use theme tokens, so a template
   changes colour, type and shape without touching layout or data.
5. **Readable at a distance.** Wall screens use large type, high contrast and
   big touch targets.

## Device modes

One installation can be used in three ways.

| Mode                 | Where                                                                     | Shows                                                                | Can do                                                              |
| -------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------- |
| **Family Board**     | An old tablet or a wall-mounted screen in the kitchen                     | Running today list, this week's calendar, groceries, chores, dinners | Tick list items and chores; unlock with a PIN for anything personal |
| **Calendar Display** | A screen in the hall or by the door                                       | Hour-by-hour day view with a "now" line, and a "Still to come" list  | Nothing to edit; it stays correct for days                          |
| **Family Hub**       | Phones and computers, on the home network or a family-only hosted address | The full app: every module                                           | Everything a member's role allows                                   |

**Locking a device.** Board and Calendar Display are set by an adult or admin on
the device itself. With **Stay locked after a restart** they stay locked for 30 days,
across reloads and restarts; without it, only until the browser closes (at most
12 hours). To change or leave the mode, an adult picks their name and enters their
PIN, or their password if they have no PIN. A PIN works only on a locked screen or for
the person signed in. Web opened with a PIN asks for the password before sensitive
actions. A locked device cannot open other
modules, settings or personal data, through the UI or crafted requests. Admins
see and release locked devices under Household → Devices.

**Wall strip.** Both wall modes share one top strip, full width, with a hairline
under it:

- left: the date in the display font ("Monday 14 December"), and under it a
  key of family members, each a small picture and a name;
- right, in one row: a pill saying which mode the device is locked to
  ("Locked: Family Board"), the weather in words ("11° light rain"), and the
  time, large, in the display font.

**Family Board layout.** Two columns. Left (about 380 px, divided by a hairline):
**Today**, with the note "finished items clear on their own", and the running
today list. Right: **This week** as seven day tiles (today outlined in the
accent; each event a small block with a left bar in the person's colour and an
emoji), then three cards in a row: 🛒 Groceries, 🧹 Chores today, 🍲 Dinners.
Groceries and chores are tickable rows with a square box; chores show their
stars and the person's face. Other household lists follow under the groceries.
Ticking a chore opens the PIN box with its person chosen, because stars belong to
a person. In landscape the board fills the screen without scrolling the page, and
type grows on bigger screens. A list that is too long scrolls in its own box and says
how many items are hidden ("3 more ↓"); finished events and ticked groceries go last.
On landscape tablets up to 1180 px wide, the week runs across the top, with Today and
the cards side by side below it. Upright tablets (up to 1000 px) show Today and Chores
first, then the other cards and the week, and the page may scroll.

**Calendar Display layout.** Two columns. Left: **Day view**, an hour grid from
morning to night; each event is a block tinted with, and barred by, its first
person's colour, showing its emoji, title and faces. Overlapping events sit
side by side. A "now" line with a dot crosses the grid, and past events fade.
Right (about 360 px): **Still to come**, the running today list.
The grid runs from 7:00 to 22:00 and widens for earlier or later events; an overnight
event adds only its first or last hour. All-day events sit in a row above it. In a
narrow side-by-side block the title stays and the time, then the faces, give way. On
tablets (761 to 1280 px) the title and start time of side-by-side events run over two
lines, and a short event is drawn taller to fit them, but never over the next event.
Up to 1000 px the two parts stack; on tablets Still to come then has two columns.

## The running today list

The heart of every mode.

- Events, routines and timed chores for today appear as one list in time order.
- Ended calendar events disappear automatically. All-day items stay until the
  day ends. Unfinished chores and routines stay visible as **Overdue** after
  their due time; completion removes them. When everything is done, the list says so.
- The current item is outlined and marked **Now**.
- Each item shows the start and end time, an emoji, a title, a short detail and
  **the faces of everyone involved**. Items for several people show all of them
  and say how many ("3 people"); whole-family events show everyone.
- On the Hub, the member filter narrows the list to one person, and each item opens
  its own page (Calendar, Chores or Routines). The Today card has no arrow, because
  no single page shows everything in it. Calendar holds events and reminders only.
- It stays correct across midnight, timezone and daylight-saving changes, and on
  screens left on for days.

## Family Hub

The full app. On computers a left menu lists every module; on phones a bottom bar
holds Overview, Calendar, Chores and Lists, and **More** opens the rest.

**Shell (web).** A flat left menu about 230 px wide on the surface colour, with a
hairline on its right (no floating card). From top to bottom: the household name
with "N members" under it; every module as a row with an emoji tile tinted in
that module's colour (the open module gets a raised background and bold text); a
divider; Household and Preferences; empty space; then the signed-in person's
face and name with a **Sign out** icon (a door and arrow). A round button on the menu's edge
collapses it to emoji only; the browser remembers the choice. The page sits to the right with
generous padding.

**Page header.** On every page: the module emoji and title in the display font,
a one-line description under it, and on the right a small "Synced" status with a
dot plus the page's main action as a filled pill ("New event", "Invite"). In the top
bar, beside the page title, on pages that show people's items: a row of member
chips (**Everyone**, then each person with their face), a ＋ at the end for
admins to add a person, and a rounded search box. (The chips are in
the top bar on purpose, to save a row.)

**Shell (phone).** No left menu. The header, chips (scrolling sideways) and
search stack at full width; every grid becomes one column. A bottom dock shows
Overview, Calendar, Chores, Lists and **More**, each with its emoji tile (the
current one filled with the accent). **More** opens a two-column sheet of the
other modules, each a bordered button with its emoji tile.

**Page layouts.**

| Page            | Layout                                                                                                                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Overview        | Header "Hi {name}" with "N things left today · date" and an **Add** action; chips and search; two columns: the Today card (running list), and a stack of Chores today ("2 of 5"), Tonight, Stars                         |
| Calendar        | Chips; a Day/Week/Month switch with "‹ 14–20 December ›" on the right; the week tiles, or for one day the hour grid of the Calendar Display; a Connected calendars card (account, provider, read-only or read and write) |
| Routines        | Two cards side by side: routine name, person and face, a progress bar with "3/5", the steps as chips (done steps filled), "Finishing earns 1 star"                                                                       |
| Chores          | Two cards: Today (tickable rows with stars and faces) and This week (each person with a progress bar and "N done")                                                                                                       |
| Meal planner    | A grid: meals down the side (Breakfast, Lunch, Dinner), days across; each cell an emoji and a dish. Phones show three days                                                                                               |
| Lists           | Three columns of list cards, each with a Shared or Private pill, tickable rows and "+ Add item"                                                                                                                          |
| Notes           | Three columns of note cards with an emoji title, a Shared or Private pill and the text                                                                                                                                   |
| Stars & rewards | Balances (face, name, "14 ★") beside Rewards (emoji, name, cost pill, **Redeem**); underneath, Stars earned (what each star was for, who and when) beside Redemption history with status pills                           |
| Private space   | One centred panel: lock tile, "Your private space is locked", **Unlock** and **Use recovery key**                                                                                                                        |
| Household       | Members (large face, name, role, which picture source, **Change picture**) beside Devices (each device and its locked mode; release devices here)                                                                        |
| Preferences     | Theme template swatches (three across); Overview widgets and Household modules as rows with switches; "Keep shared data offline on this device"                                                                          |

**Long histories.** Stars earned and Redemption history show 10 rows, newest
first, and **Show more** adds 10. Rewards still waiting for an adult come first, and
a daily star shows the day it was for. The regular refresh sends only about the last
two weeks of finished tasks, plus those that keep a one-time task finished; older
stars load as they are asked for, so offline the list ends with "Reconnect to see
older stars". Balances and the export always count every star.

**School achievements.** A panel on Stars & rewards, between the rewards and the
histories. An adult sets a goal: its name, the child or every child, the mark needed
(a percentage, or a grade in the adult's own words), the stars, and whether it
counts once or for every test. A child sends a result with an optional photo; an
adult approves it or sends it back with a message, and only approval gives stars,
once. The app checks percentages without rounding up; the adult judges grades.
A result keeps the mark needed and the stars it was sent with.

Only the child and the adults see a mark, note or photo. The goal's name appears in
Stars earned, where the family sees it. The panel needs a personal sign-in and a
connection: it is absent on locked devices and after a PIN unlock, and nothing in it
is saved offline. An adult adds results for a child who only has a PIN. Photos are
re-saved without location details and stay until an adult deletes them or the child
withdraws the result.

**Also part of the design.** Live weather with other places
(for example "Grandma's home") and its local time; a theme preview with **Keep**
and **Cancel** before saving; a sign-in page in the household theme. These must
fit the layouts above, not replace them. On the Overview, weather is the first
card in the right stack. **Add** opens a short menu of what the person may add.
The Overview shows Today, Chores, Tonight and Stars until someone chooses their
own cards; other modules' cards sit below the two columns. **Device mode** is on
the Household page, with the other device settings.

| Module          | Icon | What it shows                                                                                            |
| --------------- | ---- | -------------------------------------------------------------------------------------------------------- |
| Overview        | 🏠   | What is left today, member filter, search, today list, chores, tonight's dinner, star progress           |
| Calendar        | 📅   | Day, week and month views; connected Google, Microsoft, iCloud and Yahoo calendars and their permissions |
| Routines        | 🌅   | Step-by-step routines with progress; finishing earns a star                                              |
| Chores          | 🧹   | Today's jobs with stars, and each person's week                                                          |
| Meal planner    | 🍲   | A week of breakfast, lunch and dinner                                                                    |
| Lists           | 📝   | Shared and private lists                                                                                 |
| Notes           | 📌   | Shared and private notes                                                                                 |
| Stars & rewards | ⭐   | Balances, rewards to redeem, stars earned, redemption history (waiting for an adult, fulfilled)          |
| Private space   | 🔒   | The encrypted vault: unlock, recovery key, locks itself when you leave                                   |
| Packages        | 📦   | Expected deliveries with carrier, status and who they are for; added by hand or by an email automation   |
| Household       | 👨‍👩‍👧‍👦   | Members, roles, pictures, invitations, PINs, signed-in and locked devices                                |
| Preferences     | 🎨   | Theme template, overview widgets, household modules, offline storage                                     |

Every page header carries the module's icon, the sync status and its main action
("New event", "Invite"). Shared screens hide private notes, lists and the vault
until the right person unlocks.

## Visual language

**Colour.** Each template sets a background, surfaces, a main accent and a
highlight; each module has its own accent, used on its icon tile and card
titles. Member colours belong to the household, not the template, and stay the
same in every template.

**Icons and emoji.** Emoji sit in soft tiles tinted with the module or person
colour. They appear in menus, page titles, the today list, calendar events,
chores, routine steps, groceries, meals, rewards and notes. Adults choose the
emoji for each chore, routine step, reward, list and event category, with a
default per module, so children recognise their jobs by picture.

**Member pictures.** Each person is shown as one of:

- an **uploaded photo**, resized and re-saved by the server with location and
  other metadata removed, and kept with household data and backups;
- a **Gravatar**, the default for members with an email address, fetched and cached by the server so
  browsers never contact Gravatar (this keeps the strict content security
  policy and does not share visitors' IP addresses); falls back to initials
  offline; members can choose the local illustration instead;
- an **emoji** avatar, a friendly choice for children;
- **initials** on the member's colour, the default for everyone.

Only an adult can set a child's photo. Pictures on locked wall screens follow the
same privacy rules as names.

**Shape and type.** Rounded cards, generous spacing and a display font for
headings, all set by the template. Wall modes use larger type than the Hub.

**Components.**

- **Card:** surface colour, 1 px hairline border, template radius, about 14–16 px
  padding; its title in the display font, optionally tinted with the module
  colour, with a pill at the right ("2 of 5", "Shared").
- **Emoji tile:** a rounded square (40 px; 30 px in menus and the dock) tinted
  about 18% with the module or person colour.
- **Faces:** circles with a 2 px surface-coloured ring, overlapping by 8 px when
  several people share an item; 24, 30 or 56 px.
- **Today item:** a bordered row: the start time in bold with "to 15:15" under
  it, an emoji tile, the title with a muted detail ("· 3 people"), and the faces
  at the right. The current item gets a 2 px accent border and a small **Now**
  badge; finished items leave.
- **Tickable row:** a 22 px rounded square box in the module colour (filled when
  done), the text (struck through and muted when done), then stars and a face.
- **Pills and buttons:** the main action is a filled accent pill; secondary
  actions are outlined pills; status labels are small raised pills.
- **Progress bar:** 8 px high, fully rounded, filled in the module colour.
- **Switch:** 38 × 22 px; on is the accent, off is raised and muted.
- **Rows** inside cards are separated by hairlines, never by boxes.

**What to avoid.** Big hero banners, KPI tiles with large numbers, floating
glass panels and heavy shadows: the design is flat, with hairlines and tinted
tiles doing the work.

## Theme templates

There are six built-in themes, three light and three dark. The default is
**Earthy & warm**. Their colours, fonts and corner shapes, and who can choose them, are
in [THEMES.md](THEMES.md).

A theme may only set those tokens, never the layout. Fonts must be served by the app
itself, because the content security policy blocks font sites.

## Accessibility

- Text meets WCAG AA contrast in every template.
- Emoji are decorative: every item also has a text label, and pictures use the
  person's name as alternative text.
- Touch targets are at least 44 px on phones and larger on wall screens.
- Text is at least 12 px. Only the line under the logo and the initials inside a face,
  which always has the name beside it, may be smaller.
- Everything in the Hub works with a keyboard and a screen reader.

## Not in this design

- Illustrated scenery or mascots
- Leaderboards that rank children against each other
- Breadcrumbs, KPI tiles and other office-dashboard patterns

## Fit without scrolling

On computers, sign-in, setup and the Overview fit the window. When a list is too long,
it scrolls inside its card, not the page. In laptop-height windows Tonight and Stars
share a row. An Overview with extra cards added below still scrolls, as do phones.

## Logo

A family of three under one roof, in neutral charcoal, grey and white. It is the
project's mark, not part of a theme: it stays the same in every template and with
custom CSS. `public/icon.svg` is the only source; `src/Logo.tsx` shows that file.
Do not recolour it, stretch it, or add text inside the tile.
