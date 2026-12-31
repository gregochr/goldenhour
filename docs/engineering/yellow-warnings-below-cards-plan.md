# Yellow warnings sit under the cards

**Owner decision, 2026-12-31.** A Yellow Met Office warning becomes the first line of its day's "Also today" /
"Also tomorrow" block, after the sunrise and sunset cards. Amber and Red stay above the cards. It amends
`screen-spec.md` §5 item 5 and `this-week-answer-first-plan.md` (2026-12-30), which put every warning first.

**Why.** Each card a warning covers already says "Warning: ice" in the level's colour, so the lane above repeats it,
and on a phone that lane and its credit push tomorrow's best sunrise off the first screen. Amber and Red can decide
whether to travel at all, so they keep the top of the day.

## Rules

1. **Split by level only.** `YELLOW` goes below; anything else (`AMBER`, `RED`, or a level the client does not know)
   stays above, so an unknown level errs towards prominence.
2. **Rows are packed per group.** Build the lanes once per group (two filtered `buildWarningLanes` calls), so a Yellow
   lane leaves no empty row above the cards and an Amber one none below. Within a group nothing else changes: severity
   order, runs, spoken span, `tappable`, the tap route, `Updated`.
3. **Yellow lanes are the first items of the day block's own list**, under its label, before watched dates and topics:
   one `<ul>`, so the list, its name and the "+N more" `aria-controls` stay one thing. They are never counted by the
   three-lane cap and never hidden.
4. **A day with only a Yellow warning still draws the label** ("Also tomorrow"), and the block draws even with no topic
   and no watched date anywhere.
5. **Nothing in a warned column sits above its warning.** Rows: warnings first; then the existing `assignRows` order
   for the rest, treating every cell at or above a warning's row in the columns it covers as taken (first fit alone
   could put a topic in a gap above a second warning). DOM order still follows the rows. A day with no warning keeps
   its topics at row 1, unless a run it shares with a warned day is pushed below that warning: the run is not split,
   first fit may fill the gap on the unwarned days, and a gap that is left is accepted. On a phone day the warnings take
   rows 1 to n in `compareWarnings` order, column 1, and keep their run's full `dates`; no desktop `row` or `startCol`
   reaches the phone's one column.
6. **The credit** (required by the licence wherever warnings are shown) prints once per group: beside the last Amber or
   Red lane above the cards, and beside the last Yellow lane below. A phone does the same within each day.
   `showAttribution` is worked out per group: with only Yellow and a fresh feed, nothing at all is drawn above the cards.
7. **The stale line does not move.** "Last checked …, may be out of date" stays above the cards, day one on a phone,
   whether the warnings are Yellow, stronger or absent. It leaves out the credit whenever any lane in the same scope
   (the whole grid, or that phone day) carries it, above or below, and prints its own when none does. With no lane above,
   it spans the full width. The group below takes `stale` only for its credit's own wording and never draws the line.
8. **Unchanged:** the card marker and its spoken names; quiet days (any warning still stops a fold, so
   `quietDatesOf` reads both groups); the map; Further ahead; Ask. Every warning lane still comes from a window card it
   covers, so a warning that misses every sunrise and sunset has no lane on This week, exactly as before.
9. Every width behaves the same way; there is no phone-only branch.
10. **CSS.** In the day list, a topic or watched lane sharing a row with a warning keeps its own height (the credit can
    wrap and make that row taller; on the desktop one warning on the row also spans an absorber row below it,
    `days-ahead-lanes-plan.md` "Nights under their own day"). `button.wf-wlane` and the links in `.wf-wcredit` join the `scroll-margin-top` rule
    that keeps a focused lane clear of the sticky date row (WCAG 2.4.11).
11. **Accepted:** a warning whose level changes between Yellow and Amber in a poll moves lists, so focus on it is lost,
    as it already is when a warning is withdrawn.

## Tests

Model: the split, including an unknown level; packed rows; rule 5 with two overlapping Yellow runs; label columns; cap
untouched. Components: Yellow in the day list before a watched lane and a topic; Amber above; both levels on one day,
each group with one credit; Yellow alone draws label and block; stale with Yellow, with Amber, with nothing; a press
opens the same window. Quiet: Yellow alone still stops a fold. E2E smoke: phone, tomorrow reads cards, label, Yellow
lane, topics; and an Amber case stays above. Mutation-check the split and rule 5.

Existing tests to correct rather than leave passing by luck (the seed has Yellow at T+1, Amber at T+2):
`this-week-days.spec.js`, `this-week-fell.spec.js`, `WindowFirstHeatStripWarnings.test.jsx`, `heatStripModel.test.js`,
`useHeatStripModel.test.jsx`. Select lanes by `data-level`, never `.first()`.

## Docs in the same PR

`screen-spec.md` §5 item 5, `reference/plan-tab.md`, `reference/weather-warnings.md`, a note at the top of
`this-week-answer-first-plan.md`, the guide's `this-week.html` and `weather-warnings.html` sentences about where a
warning sits, the `planning.html` caption ("Each day shows its warning, then its cards"), the captions in `this-week.html`, the
`this-week-warning` crop in `guide-shots`, changelog. Alt text describes its picture, so the alts on `index.html`,
`planning.html` and `this-week.html` change only when the pictures do: `this-week-phone`, `this-week-days` and
`this-week-warning` are listed in `landing-screenshots-to-replace.md` for retaking from production after release.
