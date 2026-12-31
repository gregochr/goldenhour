# PhotoCast: Early look (days 5 to 7), the screen

**Status: design only. Don't build this until the accuracy check is done.** The owner is setting that up separately with you: a server job that works out the six Early look answers each day without showing them, then compares each one with the rating that day gets once it reaches This week. Build this screen only if Promising turns out right noticeably more often than chance. This file shows the shape of the screen, so the measuring work can produce the right data.

Design canvas: https://claude.ai/artifact/8s1rMsNSZwJSnmVyske7t2. Mocks in `mock/`: screenshots of the boards and their `.dc.html` sources. `day-grid-states.png` is the one to build from.

No feature flags. When it's built: tests, user guide text and screenshots, landing page screenshots, docs and a changelog line.

## What it is

A small look at the three days after This week: a sunrise and a sunset answer for each day, six in all. It's a hint to keep a morning free, not a rating. It comes from simple weather rules (cloud, rain, visibility), so it never uses This week's words (Worth it, Maybe, Poor), stars, maps, heat colours or amber.

## Data the screen needs (served; the client composes nothing)

Per day (three days, This week's last day + 1 to + 3):
- `date`
- `sunrise` and `sunset`, each: `state`: `PROMISING` | `UNCLEAR` | `GRIM` | `null` (no answer), `region`: one of `Northumb.`, `Dales`, `Lakes`, `N Y Moors`, only when PROMISING (optional), `why`: one served sentence, e.g. "clear skies in the Lakes, cloud elsewhere".

The measuring job should store answers in this shape, so the screen can read them unchanged later.

## Where it sits

- The last thing in This week: 16 px below This week's longest column, 16 px above the Further ahead line. This relies on the night-row fix (nights sit under their own day), which has been sent separately.
- Phone: after the last day's night cards, above Further ahead.

## Layout: the day grid

- **Desktop and tablet:** on This week's own four columns and gap. Column 1 holds the labels ("Early look" 13/700 ink, then "Sunrise" and "Sunset" 11/500 tertiary). Columns 2 to 4 hold Mon 4, Tue 5, Wed 6. In the evening, when Today has dropped and This week has three columns, keep the label column and let the three days share the rest.
- **Phone:** label column 56 px (44 at 320 px, where "Early look" shortens to "Early"), three equal day columns, 8 px gaps.
- **Day pills:** This week's day pill, a size smaller: 22 px tall, radius 11, border #3A4552, fill #121A22, 12.5/600 #C8D1DB, tabular figures. Each pill sits at the start of its column on a dashed 1 px #64768B line (This week's line is solid). Short days only: "Mon 4", never "Tomorrow".
- **Cells:** 24 px tall, radius 4, hugging their word (not full width):
  - Promising: fill #2C3A49, border 1 px #A9B6C5, ink #EDF2F7, 700. Desktop adds the region after the word: "Promising · Lakes" (region 500, #A9B6C5). On a phone the region appears only in the opened sentence.
  - Unclear: 1 px dashed #64768B border, #A9B6C5, 500.
  - Grim: no border, #93A1B2, 400.
  - No answer: "No outlook", no border, #93A1B2, 11 px.
- **Note line**, under the grid, aligned with the day columns: "Weather outlook only. Rated once it reaches This week." 11/400 #93A1B2.
- **Heights:** 100 px phone and desktop; 114 px at 320 px, where the note wraps.
- No sideways scrolling at any width, 320 px included.

## Open by default; pressing a day

- The grid is always shown. Nothing is collapsed.
- Each day column is one `<button>` (≥ 44 px: about 76 px tall including its pill). Pressing it opens that day's two served sentences beneath the grid, in place, with no dialog: "Mon 4 sunrise: clear skies in the Lakes, cloud elsewhere. Sunset: thick cloud and rain everywhere." Pressing it again, or another day, closes or swaps it. The pressed column gets a #1F2A36 fill and a 2 px #A9B6C5 underline. Pressed adds about 40 px.

## Accessibility

- The block is a region named "Early look, weather outlook only, rated once it reaches This week".
- Each day button's name: "Monday 4. Sunrise promising, Lakes. Sunset grim." For no answer: "Sunset, no outlook."
- `aria-expanded` on the day buttons; the opened sentence is announced.
- The state word is always printed; colour never carries it alone (filled, dashed, none).
- Contrast: ink on #2C3A49 about 10:1; #A9B6C5 and #93A1B2 on #0E141B above 6:1.

## States to test (see `day-grid-states.png`)

Mixed week; all six Unclear; all six Grim; one missing answer; Monday pressed; 320 px; desktop mixed; desktop pressed; the evening three-column This week; both themes if Early look shows in light.

## When built: guide, landing, docs, changelog

- `landing/guide/this-week.html`: a short section on Early look, saying it's a weather outlook, not a rating, and it becomes a rating when the day joins This week.
- Screenshots in the guide and on the landing page that show the bottom of This week.
- `DECISIONS.md`: "Early look shows days 5 to 7 as weather-rule words (Promising, Unclear, Grim), never ratings; it shipped because the accuracy check showed …" (fill in the measured result).
- `changelog.d/<date>-early-look.md`: "Under This week, Early look gives a first hint for the three days after: promising, unclear or grim for each sunrise and sunset. It isn't a rating yet; that comes when the day joins This week."
