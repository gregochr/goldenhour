# Design brief: "Early look" (days 5 to 7)

For Claude Design. Attach a desktop and a phone screenshot of the current PhotoCast screen.
**Status: shelved 2026-12-31 (owner).** The accuracy check failed, so this is not to be built: see
`docs/engineering/early-look-check-plan.md`. The design that came back is in `handoff/`, kept for the record.

## The product
PhotoCast tells landscape photographers which sunrise or sunset is worth going out for, and where. It is one dark
screen, read top to bottom: **This week** (today and the next three days, each with a sunrise and a sunset card holding a
small heat map and a rating) and then **Further ahead** (a dated list of tides, moons and meteor showers, 90 days).

## The job
Add a very small look at the three days after This week: six answers, a sunrise and a sunset for each day. A reader
should learn in two seconds whether to keep a morning free next week. It is a hint to check back, not a plan to drive on.

## What makes it hard
- **It will change a lot.** Even two days out, about a quarter of sunrise ratings later moved by two stars or more. These
  days are further off. The design must look provisional without being apologetic or covered in warnings.
- **It is not a rating.** It comes from simple weather rules (cloud, rain, visibility). This week's words are Worth it,
  Maybe and Poor. Early look must not use them or look like them.
- **"Don't know" will be common.** A row of six "Unclear" must still look intentional and worth its space.

## Content
- Name: **Early look** (alternatives welcome; not "long-term forecast", and distinct from "Further ahead").
- Three states: **Promising**, **Unclear**, **Grim** (better words welcome). At most about 10 letters each.
- Optional, on Promising only and where it fits: the best of four regions, in short form: `Northumb.`, `Dales`, `Lakes`,
  `N Y Moors`.
- One short line saying these are not rated yet.
- Days read `Mon 4`, `Tue 5`, `Wed 6`.

## Rules
- Placement: under This week's cards, above the Further ahead bar. Propose another place only with a reason.
- Height: aim for 100 px or less, on a phone (390 x 844) as well as desktop. State the height of each option.
- No sideways scrolling, including at 320 px wide.
- No maps, stars, place names, percentages, "Best" labels, or up and down arrows.
- The word is always printed. Colour never carries the meaning alone.
- **Amber and orange are reserved for Worth it.** Promising needs another treatment: tone, weight, fill or shape. Lilac
  means bookmarked, and pale blue-cyan means tide, so avoid those too.
- Whether it can be pressed is open. If so, it expands in place and shows only a sentence of why; no new dialog.
- Any pressable target is at least 44 px on a phone. Text contrast is at least 4.5:1.

## Visual language
- Font: Figtree. Sentence case, no uppercase labels, no monospace. Dates use tabular figures.
- Sizes: 10 kicker, 11 meta, 12.5 row, 13 control, 14 reading, 16 title. Nothing under 10.
- Colours: background `#0E141B`, surface `#172029`, chip `#1F2A36`, line `#26323F`, edge `#64768B`, ink `#EDF2F7`,
  secondary ink `#A9B6C5`, tertiary ink `#93A1B2`.
- For reference only, This week's verdict colours: Worth it `#FF9F40`, Maybe `#D69A48`.
- Corners: badges 4, controls 12, cards 16. Flat fills; no gradients.

## Please deliver
1. Three different directions, each on desktop (about 1036 px of content) and phone (390 px), in place between the last
   This week cards and the Further ahead bar.
2. For your preferred one: a mixed week, all six Unclear, all six Grim, one missing answer, and the 320 px layout.
3. The final words for the name, the three states and the "not rated yet" line.
4. A short spec: heights, spacing, colours, type sizes, and what a screen reader hears.
