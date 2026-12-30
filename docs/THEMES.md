# Built-in themes

A theme sets colours, fonts and corner shape. It never changes the layout or what
someone is allowed to do. The same six themes work in the Family Hub, the Family
Board and the Calendar Display.

The colours live in `src/themes.ts`. An automated test checks that the tables below
match it.

## The six themes

| Theme                       | Type  | Headings      | Body text | Corners |
| --------------------------- | ----- | ------------- | --------- | ------- |
| Earthy & warm (default)     | Light | Fraunces      | Figtree   | 14 px   |
| Sunset Coral                | Light | Fraunces      | Figtree   | 16 px   |
| Energetic, modern & vibrant | Light | Sora          | Figtree   | 18 px   |
| Dark, bold & futuristic     | Dark  | Space Grotesk | Figtree   | 10 px   |
| Industrial & bold           | Dark  | Archivo       | Archivo   | 4 px    |
| Electric & dramatic         | Dark  | Space Grotesk | Figtree   | 12 px   |

The fonts are served by the app itself. Dark themes suit wall screens that are always
on.

## Main colours

| Theme                       | Page      | Cards     | Text      | Muted text | Accent    | Text on accent | Soft areas | Lines     |
| --------------------------- | --------- | --------- | --------- | ---------- | --------- | -------------- | ---------- | --------- |
| Earthy & warm               | `#F3EFE4` | `#FBF8F1` | `#2E2218` | `#6B5A4A`  | `#5A3E2B` | `#FFFFFF`      | `#E6ECDC`  | `#D3C9B4` |
| Sunset Coral                | `#FFE5DE` | `#FFF6F3` | `#351016` | `#7A4A50`  | `#A52E36` | `#FFFFFF`      | `#FFD4C7`  | `#C88680` |
| Energetic, modern & vibrant | `#F9F9F9` | `#FFFFFF` | `#171717` | `#5D5D5D`  | `#171717` | `#FFF21A`      | `#F1F1F1`  | `#DEDEDE` |
| Dark, bold & futuristic     | `#171717` | `#222322` | `#F2F2F2` | `#A3A8A3`  | `#39C95A` | `#0B1A0F`      | `#2C2E2C`  | `#3A3D3A` |
| Industrial & bold           | `#2A2A2A` | `#333333` | `#F0F0F0` | `#C0C0C0`  | `#E10600` | `#FFFFFF`      | `#3D3D3D`  | `#4A4A4A` |
| Electric & dramatic         | `#050505` | `#140A22` | `#F4F2FF` | `#A9A2C4`  | `#00E5FF` | `#050505`      | `#3B0A6B`  | `#2A1A45` |

The Industrial accent is too dark for text on its grey background, so text and thin
lines start from `#FF867B` instead.

## Feature colours

These tint the sidebar icons, card headings, checkboxes and progress bars.

| Theme                       | Calendar  | Routines  | Chores    | Meals     | Lists     | Notes     | Rewards   |
| --------------------------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- |
| Earthy & warm               | `#4F6E38` | `#4F6E38` | `#A8620F` | `#8A3F1F` | `#5A3E2B` | `#6B5A4A` | `#A8620F` |
| Sunset Coral                | `#A52E36` | `#6B2A5A` | `#C2410C` | `#E25454` | `#351016` | `#7A4A50` | `#B3541E` |
| Energetic, modern & vibrant | `#7B3FF2` | `#0B8F7A` | `#171717` | `#E0442F` | `#7B3FF2` | `#5D5D5D` | `#B49B00` |
| Dark, bold & futuristic     | `#39C95A` | `#5FD3C4` | `#E0B23A` | `#FF6B5E` | `#9AA7FF` | `#C9C9C9` | `#E0B23A` |
| Industrial & bold           | `#C0C0C0` | `#C0C0C0` | `#FF4A3D` | `#FF4A3D` | `#C0C0C0` | `#C0C0C0` | `#FFB020` |
| Electric & dramatic         | `#00E5FF` | `#7CF5C4` | `#FFD166` | `#FF7AA8` | `#C86BFF` | `#A9A2C4` | `#FFD166` |

Each person's own colour stays the same in every theme.

## Choosing a theme

- An admin sets the household default. Locked wall screens use it unless a theme was
  chosen for that device.
- An admin can limit which themes other people may pick. Someone using a theme that
  is switched off sees the household default, and their own choice returns if it is
  allowed again. Admins can always pick any theme.
- Choices saved under an older theme name still work and open the closest theme here.

## Contrast

Automated tests check text on cards, text on buttons, and the accent, delete, waiting
and synced colours against a contrast of at least 4.5:1. This is not a complete
accessibility check of every screen; that work is still open.

## Planned

Custom CSS uploaded by an admin, with a preview and a safe fallback, and themes that
can be installed as packages.
