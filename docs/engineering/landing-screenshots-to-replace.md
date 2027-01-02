# Landing and guide screenshots to replace

Internal checklist (see `website-editorial-guide.md`, rule 3). Replace each with a production
capture when a suitable photographic forecast arrives, keep the file name, width/height
attributes and alt text accurate, then tick it off here. When a home-page capture is real, drop
"Example forecast." from its caption.

## Warning chips (retaken from the live app 2027-01-02, v2.48.2)

The eleven pictures in which a weather warning shows (`WARNING_SHOTS` in `frontend/scripts/guide-shots/shots.mjs`),
dark and light, are production captures of the sunrise of Sat 2 January 2027, with a real Yellow warning of ice in
force. The sunrise had just passed, so the app was read through its own admin Rewind (`X-Rewind-To`, 07:30 UTC), which
turns the clock back and changes no forecast data. Only GET requests were sent. The home, bookmarks, plans and personal
ratings were withheld from the page, so no home marker or drive time shows. Map tiles were drawn without seams.

- [x] All eleven, dark and light, with captions ("Live forecast, 2 January 2027.") and alt texts
- [ ] No Amber or Red warning was in force: retake `warn-places.webp`, `warn-where.webp` and `warn-region-label.webp`
  on one if a level above Yellow is wanted
- The home page's pair keeps "Example forecasts.", because `this-week-phone` is still a sample

## Production captures of 2026-12-31 (app v2.47.7)

Taken from the live app for the sunrise of Fri 1 January 2027. The home postcode, home marker, drive times and bookmarks
were withheld from the page, so times are the best place's own. No forecast figure was changed. Map tiles were drawn
without seams.

- [x] `landing/map-phone.webp` (home page; its pair `this-week-phone` is still a sample, and the caption says so)
- [x] `guide/shots/map-phone.webp`, `map-split.webp`, `map-sunset.webp`, `open-map.webp` (now 1600 x 900, no place open)
- [x] `guide/shots/warn-map-chips.webp`, `warn-map-open.webp`, `warn-where.webp` (now 630 x 864), `warn-places.webp`,
  `warn-region-label.webp` (now 902 x 358), `warn-callout.webp` (now 768 x 638)
- [ ] Still outstanding: `map-hot-topics.webp`, `map-window.webp`, `ask-on-map.webp`, `map-tide.webp`, and
  `tide-match.webp`, which needs a day when high water falls at sunrise or sunset
- [ ] The This week pictures: they wait until Yellow warnings have moved under the cards and that is released
  (decided 2026-12-31)

## Sun | Night (`night-nav-plan.md`, 2026-12-31): production captures to retake after release

These show the old window control, the kind chip, or the Aurora chip on a Sun map, and cannot be retaken truthfully
until the change is released. No sample picture replaces a production one without the owner. Rewrite each alt text with
the picture.

- [x] `landing/map-phone.webp` (home page)
- [x] `guide/shots/map-phone.webp` (`map.html#shot-map-phone`): switch in the picker row, time-only pill, no Aurora button
- [x] `guide/shots/map-split.webp` (`map.html#shot-map-split`): its alt says "Aurora possible" on a sunrise
- [x] `guide/shots/map-sunset.webp` (`map.html#shot-map`), `open-map.webp` (`this-week.html#shot-open`)
- [x] `guide/shots/warn-map-chips.webp`, `warn-map-open.webp`, `warn-places.webp`
- [x] `guide/shots/warn-callout.webp` (`map.html#shot-warn-callout`): its alt says "Aurora possible" on a sunrise

Retaken from the local sample build with the change: `map-window`, `map-book` and `ask-on-map` (all Sun), plus the
new `night-cards` (`this-week.html#nights`), `shoot-question` (`getting-started.html#shoot`), `night-aurora`,
`night-map` and `night-meteor` (`night-sky.html`) pictures.

## Day | Night switch, and sunrise or sunset on the window button (2027-01-01)

Retaken from the local sample build with the change: `map-window`, `map-book`, `ask-on-map`, `map-place-panel`,
`night-map`, `night-aurora` and `night-meteor`. The production pictures listed above (`map-phone` twice, `map-split`,
`map-sunset`, `open-map`, `warn-map-chips`, `warn-map-open`, `warn-places`) still show the older window control with no
Day | Night switch and no sunrise or sunset symbol (since retaken, 2027-01-02, above).

## The five guide pictures that still showed forecast stars (2026-12-31)

`aurora-strip`, `aurora-banner`, `map-place-panel`, `bookmark-undo` and `find-open` were replaced by illustrative local
captures with `capture.mjs` (seeded places, made-up ratings, aurora alert, hot topics and written summaries), at the same
file names and sizes, each captioned "Example forecast.". None shows a star on a forecast (the How it's changed graph
keeps its stars). `aurora-banner` is captured from a wider window and scaled down, so its text is smaller within the
picture than before; `find-open` has `or` typed. A production capture of any of them is still welcome.

`landing/map-phone.webp` (home page) was left for a live production capture (taken 2026-12-31, above). The script can
take it from sample data (`map-phone-home`), but a run with no names skips it.

## Also good moved inside its card (2027-01-02)

"Also good", "Early promise" and a "Best bet" that is not the week's best are now in the card's top row, not in a notch
over its edge. `this-week-phone` (also the home page's hero) and `this-week-days` were retaken from a local build with
`capture.mjs`, same names and sizes; `this-week-days` shows no such label in this capture. The production retake already
listed below for both covers them.

- [x] `guide/shots/this-week-phone.webp`, `this-week-days.webp`, local sample captures

## Yellow warnings moved under the cards (2026-12-31)

`this-week-phone` (also the home page's hero), `this-week-days` and `this-week-warning` were retaken from a local build
with `capture.mjs`, with sample data, so the pictures match the new order on release day; captions keep "Example
forecast.". `this-week-phone` stays 860 x 1658 (its first screen no longer reaches a warning lane), `this-week-days` is
1600 x 2578 and `this-week-warning` 1600 x 1906 (its crop runs from the Amber lane above the cards to the Yellow lane
below them). A production retake is still welcome.

- [x] `guide/shots/this-week-phone.webp`, `this-week-days.webp`, `this-week-warning.webp`, local sample captures

## This week leads with the answer (`this-week-answer-first-plan.md`, 2026-12-31)

`this-week-phone` (also the home page's hero), `this-week-days`, `this-week-warning`, `quiet-days` and `your-places-row`
were retaken from a local build with `capture.mjs`, with illustrative ratings and topics, and captioned "Example forecast."
(`this-week-top` and `menu` are unchanged). New sizes: `this-week-phone` 860 x 1658 (a 430 px wide phone, so the week line reads whole), `this-week-days` 1600 x 2570,
`quiet-days` 780 x 340, `your-places-row` 1600 x 102. Later the same day This week stopped printing stars beside places
(owner), and `this-week-phone`, `this-week-days`, `this-week-warning` and `quiet-days` were retaken the same way at the
same sizes. Retake from production:

- [ ] `guide/shots/this-week-phone.webp` (also on the home page), with `map-phone.webp` as a pair, when a Worth it or
  Standout sunrise or sunset is forecast; drop "Example forecast." from both captions then
- [ ] `guide/shots/this-week-days.webp`, `this-week-warning.webp`, `quiet-days.webp`, `your-places-row.webp`

## Shots that show the old drive filter default (2026-12-30)

The drive filter now starts at Any every day. Retake from production, with its pair `map-phone.webp` (both are captured
together), keep the file name and size, and rewrite the alt text if needed:

- [x] `guide/shots/this-week-phone.webp` (also on the home page): replaced by a local capture, 2026-12-31 (above)
- [x] `map-phone.webp` (home page): retake with it, as a pair

## Screenshots that show the old map labels (`golden-labels-plan.md`, 2026-12-30)

Rating colours are now grey (Poor), amber (Maybe), orange (Worth it) and gold (Standout), a label fills up as the rating
improves, no label has a filled end, and a tide that does not suit a place no longer fades its label. The pictures listed
in the next section predate this too, so retake them once. Alt text changes only with a new capture; these describe the
old look:

- [x] `map.html#shot-warn-region-label` ("solid orange end for Worth it")
- [ ] `map.html#shot-tide` ("1 of 3 coastal spots are dimmed")
- [ ] `map.html#shot-tide-match` ("6 of 21 coastal spots are dimmed"); `map-tide` and `tide-match` also show the old footer

## Screenshots that show the old rating colours (`verdict-green-plan.md`, 2026-12-29)

The rating colours are now grey (Poor), amber (Maybe) and green (Worth it and Standout; the Standout label green all
over, no longer reversed). Every picture that shows a rating mark, a verdict word or the rating pill predates this and needs
retaking; none was retaken with the change. Keep file names, sizes and pins, and rewrite each alt text with its picture
(`map.html#shot-warn-region-label` still says "solid orange end", as its picture does).

- [x] `map-phone.webp` (home page)
- [x] `guide/shots/map-book.webp` (also on the home page) — local seeded build, 2026-12-30
- [x] `guide/shots/map-phone.webp`, `map-split.webp`, `map-sunset.webp`, `open-map.webp` — production, 2026-12-31
- [ ] `guide/shots/ask-on-map.webp`, `map-window.webp`, `map-hot-topics.webp`
- [x] `guide/shots/map-place-panel.webp`, `bookmark-undo.webp` — local seeded build, 2026-12-31 (above)
- [x] `guide/shots/warn-callout.webp`, `warn-map-chips.webp`, `warn-map-open.webp`, `warn-places.webp`,
  `warn-region-label.webp`
- [ ] `guide/shots/menu.webp`, `this-week-top.webp`, `this-week-days.webp`, `this-week-warning.webp`,
  `this-week-phone.webp` (also on the home page), `quiet-days.webp`, `your-places-row.webp`
- [x] `guide/shots/find-open.webp`, `aurora-strip.webp`, `aurora-banner.webp` — local seeded build, 2026-12-31 (above)

`further-ahead-*`, `map-tide`, `tide-match`, `warn-where` and `shot-ahead` show no ratings.

## Screenshots that show stars where the app now says words (`verdict-words-plan.md`, `night-words-plan.md`, 2026-12-28)

The captions and the guide's text say words; these pictures still show stars. Retake each from the
finished app, keep the file name, size and annotation pins, and rewrite its alt text with the picture (the alt texts still
describe the old capture on purpose). Stars are correct, and should stay, on a sunrise or sunset that has passed, in How was it? and in the graph of How it's
changed. Aurora and astro nights speak words too (`night-words-plan.md`), so `aurora-banner`, `aurora-strip` and the night
in `map-phone` need retaking.

Map marks are a short grey dash (Poor), a thin amber bar (Maybe), a solid orange end on the label (Worth it) and the
whole label reversed (Standout); elsewhere a small 16px mark of the same shapes (`lit-end-labels-plan.md`).

Retaken from a local build on 2026-12-29 (seeded fixture, illustrative ratings; `capture.mjs`):

- [x] `guide/shots/map-phone.webp` — header best in words; marks on the chips
- [x] `guide/shots/map-book.webp` (also on the home page), `map-split.webp` — header best, day row and rating line in words; marks on the chips; How it's changed over its starred graph
- [x] `guide/shots/map-sunset.webp`, `ask-on-map.webp` — header best in words; marks on the chips
- [x] `guide/shots/map-window.webp` — header best in words (pins unchanged)
- [x] `guide/shots/map-hot-topics.webp` — marks on the chips
- [x] `guide/shots/open-map.webp`, `warn-callout.webp` — the rating as a word with its mark in the panel; header best and chips
- [x] `guide/shots/warn-map-chips.webp`, `warn-map-open.webp`, `warn-places.webp`, `warn-region-label.webp` — marks on the chips and header best in words
- [x] `guide/shots/menu.webp`, `this-week-top.webp` — the filter as Any, Maybe and up, Worth it
- [x] `guide/shots/your-places-row.webp` — each place's rating as a mark and word
- [x] `guide/shots/quiet-days.webp` — "nothing better than Poor"
- [x] `guide/shots/this-week-days.webp`, `this-week-warning.webp` — no stars on the week's best or the cards, lanes naming a best place in words

These need a production capture:

- [x] `map-phone.webp` (home page) — header "best" with the mark and word; a mark in place of each chip's stars; the night in "Other windows" named ("Aurora Tonight"), with its mark and word
- [x] `guide/shots/aurora-strip.webp` (`night-sky.html#shot-strip`) — the best place with its mark and word, not "4 stars"
- [x] `guide/shots/aurora-banner.webp` (`night-sky.html#shot-banner`) — the best site with its mark and word, not "1 star"
- [x] `guide/shots/map-place-panel.webp` — day row and rating in words, no "4★ sky" line, Red Sky and Golden Hour as Strong, Moderate or Weak, the tide as Good or Off
- [x] `guide/shots/bookmark-undo.webp` — the same panel changes as `map-place-panel`, with marks on the chips
- [x] `guide/shots/find-open.webp` — each result's rating as a mark and word
- [x] `guide/shots/this-week-phone.webp` (also on the home page), local capture 2026-12-31 — the week's best and every card without stars, with the count of places worth it in the region that looks best
- [ ] `field-*.webp` (home page) — genuine historical captures and never replaced by this list; see the notes below

`further-ahead-*`, `map-tide`, `tide-match`, `warn-where` and `shot-ahead` show no ratings.

## Production captures of 2026-12-30

`shot-ahead.webp` was retaken from production on 2026-12-30 (app v2.47.5); only the Further ahead filter buttons were
hidden, and no date or figure was changed. `map-book.webp` was retaken the same day from the local seeded build
(illustrative ratings).

The hero pair (`this-week-phone.webp` and `map-phone.webp`) was captured on 2026-12-30 but held back because the week's
best was only Maybe; retake both together when a Worth it or Standout sunrise or sunset is forecast.

## Production captures of 2026-12-23

`map-phone.webp` (home page), `shot-ahead.webp`, and `guide/shots/this-week-phone.webp`, `map-place-panel.webp`,
`tide-match.webp`, `find-open.webp`, `bookmark-undo.webp` and `aurora-banner.webp` were taken from production on
2026-12-23, with the home marker, reach rings, origin chip and drive figures hidden for privacy. No forecast figure was
changed. `capture.mjs` skips the ones it knows unless they are named.

## Home page (`landing/index.html`)

- [x] `guide/shots/this-week-phone.webp` — hero, This week on a phone (also used in the guide; production, 2026-12-23)
- [x] `map-phone.webp` — hero, the map view a card opens. The hero now uses `landing/map-phone.webp`, a production phone
  capture (retaken 2026-12-23). `guide/shots/map-phone.webp` stays in the guide (`map.html#shot-map-phone`) as the
  local capture.
- [x] `shot-ahead.webp` — Further ahead, in the planning section (production, 2026-12-23)

The Hadrian's Wall images (`field-*.webp`) are genuine historical captures and the owner's own
photograph. Never replace them.

## Guide placeholders (`landing/guide/`) — hidden on the public site until captured

These figures hold a striped `.ph` block instead of an image; `guide.css` hides them
(`.shot:has(> .ph)`). Filling one: see `landing/README.md`, "Filling a placeholder screenshot".
The figure ids are pinned by `frontend/src/test/guideShotPlaceholders.test.js`.

- [x] `finding-places#shot-find-open` — the Find panel with results (2026-12-23)
- [x] `your-places#shot-star-toggle` — Bookmarked button and the Undo message (2026-12-23)
- [x] `night-sky#shot-banner` — the Pro aurora banner (Moderate forecast night, 2026-12-23)
- [x] `map#shot-tide-match` — tide panel on a good match (2026-12-23)
- [ ] `further-ahead#shot-warn-coming-up` — a warning entry in Further ahead
- [ ] `weather-warnings#shot-warn-ask` — an Ask answer that mentions a warning
- [ ] `weather-warnings#shot-warn-stale` — the out-of-date warnings line

No visible link or sentence points at these hidden figures (audited 2026-11-28; the one link,
weather-warnings → `further-ahead#shot-warn-coming-up`, was removed). One indirect route
remains: `guide/moved.js` sends an old `planning.html#shot-warn-coming-up` bookmark to
`further-ahead.html#shot-warn-coming-up`, which lands at the top of the right page while the
figure is hidden. When filling a placeholder, restore any "See …" link you want to it.

## Guide screenshots that show the card as it was before the one place card (`one-place-card-plan.md`)

A local capture has made-up ratings, so these wait for a production capture. Their alt text describes what is in the
picture today and must be rewritten with the new image.

- [x] `guide/shots/map-place-panel.webp` (`map#shot-map-place-panel`) — retaken from production 2026-12-23
- [x] `guide/shots/warn-callout.webp` (`map#shot-warn-callout`) — retaken 2026-12-29, the current card

The two `map-phone.webp` images show the map with no place open, so this change does not touch them.

## Guide screenshots likely from local builds (confirm, replace when convenient)

`map-book` (guide and home page) and `map-split` were retaken from the local seeded build on 2026-12-29.

Committed with the one-screen and screen-spec series (2026-11-24/25) and probably captured
locally: `ask-on-map`, `further-ahead-filters`, `further-ahead-list`, `further-ahead-tide`,
`map-hot-topics`, `map-sunset`, `map-tide`, `map-window`, `open-map`, `quiet-days`,
`this-week-days`, `this-week-top`, `this-week-warning`, `your-places-row` (all in
`landing/guide/shots/`). Their guide captions describe the interface only and make no claim about
the forecast, so they are not misleading as they stand.

## Guide screenshots that may still show the old floating card on a laptop (place panel, 2026-11-28)

The docked place panel (`map-place-panel-plan.md`, P1) replaced the floating card on every width but the phone.
`map-place-panel.webp` and `warn-callout.webp` were retaken for it (from the seeded local stack, with an illustrative
write-up). Check these for a floating card on a laptop frame, and retake any that show one, captioning by what the shot
shows ("Example forecast." only for illustrative ratings) and keeping the file name and figure id:

- [x] `guide/shots/map-sunset.webp`, `map-tide.webp`, `map-window.webp`, `open-map.webp`, `warn-map-open.webp` and
  `ask-on-map.webp`; `map-phone.webp` is the phone card and is unchanged (all retaken 2026-11-29: each shows the docked
  place panel or none, never a floating card)

## Guide shots that still show the old controls (UI controls U2/U3, 2026-11-29)

U2 and U3 (`ui-controls-plan.md`) changed every close, disclosure, menu and "go" mark. These shots could not be retaken
from the seeded local fixture, so they still show the old marks (✕ in a box, "Open ▴", ▸, →). Retake each when a
forecast with the content it documents is available; keep the file name, size and any annotation pins.

- [x] `map-tide.webp`, `map-window.webp`, `further-ahead-tide.webp` — annotated figures (numbered pins and a key fixed
  to the crop): retake and re-pin together
- [x] `map-hot-topics.webp`, `open-map.webp` — need a window with hot topics
- [x] `aurora-strip.webp` — needs an aurora alert
- [x] `quiet-days.webp` — needs a quiet-day fold
- [x] `this-week-days.webp` — needs King tide / Supermoon lanes and a watched date (only a `›` changed)

## Every guide shot retaken after the UI controls series (2026-11-29)

Every file in `landing/guide/shots/` and `landing/shot-ahead.webp` was retaken from a local build on `main` after U1 to U6
(closes, chevrons and carets, `›`, buttons in place of action pills, the radius and type scales) by
`frontend/scripts/guide-shots/capture.mjs` (see `landing/README.md`, "Retaking the guide's screenshots"). The seeded
fixture has no hot topics, tide curve, aurora alert, quiet day, watched date or five-day tide run, so those shots
(`map-tide`, `map-window`, `further-ahead-tide`, `map-hot-topics`, `open-map`, `aurora-strip`, `quiet-days`,
`this-week-days`) and the written summaries on `map-place-panel` and `warn-callout` are taken with illustrative content
added in the browser. Their ratings are illustrative: keep "Example forecast." where a caption has it. The home-page
boxes at the top (`this-week-phone`, `shot-ahead`) were ticked on 2026-12-23, when production captures replaced them,
and the hero caption lost "Example forecast.".

Retaking since 2026-12-02: the script's dates are no longer fixed to 29 November. Day 0 is the backend's first served day
(today's UK civil date) and every mock and card label is an offset from it, so any shot can be retaken on any day. The
exception is wording that names a weekday or date in a shot's alt text or key: keep that generic ("Today") for a retaken shot.

## Home page production captures that show the old topic controls (Fell F5j T4, 2026-12-18)

Checked against the F5j map (hot topics as buttons after the toolbar, a symbol on each marked place, none in the window
menu). None shows topics in the window menu or a Big seas bolt, and none is wrong enough to need a caption change, but each
predates the Fell map and draws topics the old way. Replace them with production captures of the current map (a window with
two topics switched on makes the best one), keeping file names and sizes:

- [x] `map-phone.webp` — retaken from production 2026-12-23 (the right-edge column of topic buttons)
- [ ] `field-map.webp` — shows the old "No hot topics on this window" chip under the window control and a "Hot topics ·
  next four days" strip at the bottom left
- [ ] `field-decide.webp` — the same two (the strip, and "No hot topics" behind the opened Steel Rigg place panel)

## Retaken for Your places above This week (2026-12-19, `your-places-line-plan.md`)

`your-places-row`, `this-week-days`, `quiet-days`, `this-week-phone`, `this-week-top`, `this-week-warning` and `menu`
(all in `landing/guide/shots/`) were retaken from a local build with `capture.mjs`, on the seeded fixture with illustrative
ratings and bookmarks (so each is still a local capture, as the lists above record). `this-week-phone` is also the home
page's hero (`landing/index.html`; its alt there needed no change). `this-week-top` is cropped to the masthead and the lens
only (it no longer reaches the Your places line, which sits under it); `this-week-warning` does not show the strip
(its crop starts at the warning lane); `menu` shows a sliver of it under the lens bar, behind the open menu. New sizes: `your-places-row` 1600 x 102, `this-week-days` 1600 x 1298,
`quiet-days` 780 x 338, `this-week-top` 1680 x 296; the others keep theirs.

`this-week-phone` has since been replaced by a production capture (2026-12-23), 639 x 1233.

## Heat colours blend (2026-12-21, `docs/design/heat-ramp-blend/`)

- [x] `map-phone.webp` (retaken from production 2026-12-23)
- [ ] `field-map.webp` and `field-decide.webp` show the pre-blend heat colours (tan and
  rust in light, the old gold ramp in dark) and need a production recapture. The local capture script does not retake them.

## Shots that still show the old place card (one-place-card phase 3, 2026-12-23)

The map's place card now has a row of sunrises and sunsets, a conditions box without cloud bars, the Pro figures on the
card, and no "Four days here" link, "Every event here" toggle or "Show in This week". Retake these from production,
keeping the file name and figure id, and rewrite the alt text to match the new picture:

- [x] `guide/shots/map-place-panel.webp` (`map.html#shot-map-place-panel`): retaken from production 2026-12-23
- [x] `guide/shots/warn-callout.webp` (`map.html#shot-warn-callout`): retaken 2026-12-29 with the current card
- [ ] `field-decide.webp` (home page): a historical Steel Rigg capture with a place panel open. It is a genuine capture,
  so per the rule above never replace it; listed only so it is known that the panel in it is an older one

## Shots that still show the cloud heading and tide height (2026-12-24)

The place panel no longer names a cloud or clear sky ("High cloud overhead"), and its tide line no longer ends in a
height. Retake from production, keeping the file name and figure id, and rewrite the alt text to match:

- [x] `guide/shots/map-place-panel.webp` (`map.html#shot-map-place-panel`): showed "High cloud overhead" and a tide
  line ending "-1.9 m"; replaced by the local capture of 2026-12-31

## Ask footer and allowance wording (2026-12-26)

- [x] `guide/shots/ask-on-map.webp` (`ask-photocast.html#shot-ask`): retaken 2026-12-29 ("30 of 30 questions left today")

## Ask question buttons (2026-12-26)

- [x] `guide/shots/ask-on-map.webp` (`ask-photocast.html#shot-ask`): retaken 2026-12-29, showing the question buttons

## How a forecast has changed (`forecast-moved-plan.md`, 2026-12-27)

The new guide text has no picture yet. After the release, capture from production:

- [ ] a place card whose line reads "4★ until …" and whose panel shows How it's changed with its graph, for
  `guide/reading-the-forecast.html#changes`
- [x] `guide/shots/map-place-panel.webp` (`map.html#shot-map-place-panel`): shows How it's changed (local capture,
  2026-12-31)

## Shots that still show the old go button (`getting-there-placement-plan.md`, 2026-12-26)

The button now has a ↗ at the right in place of the navigation arrow, and the line under it gives the arrival, the drive
and the destination. Retake from production, keeping the file name and figure id, and rewrite the alt text if needed:

- [x] `guide/shots/map-place-panel.webp` (`map.html#shot-map-place-panel`): local capture, 2026-12-31
- [x] `guide/shots/warn-callout.webp` (`map.html#shot-warn-callout`): retaken 2026-12-29; its crop holds no button
- [ ] `field-decide.webp` (home page): a genuine historical capture, so per the rule above never replace it; listed only
  so it is known

## Planning between a few places (`plan-a-shoot-plan.md`, P3)

The new guide section has no picture yet. After the release, capture from production, with invented or cleared places:

- [ ] the plan page after its opening time, for `guide/planning.html#choosing`
- [ ] the strip on This week, for the same section
- [x] `guide/shots/map-place-panel.webp` (`map.html#shot-map-place-panel`): shows the ＋ Plan button beside the
  directions button (local capture, 2026-12-31)

## Shots that still show the score bars (`verdict-words-plan.md` phase 2, 2026-12-28)

The place card now words Red Sky and Golden Hour as Strong, Moderate or Weak, and the tide as Good or Off. Retake from
production and rewrite the alt text ("Red Sky, Golden Hour and Tide match bars") to match:

- [x] `guide/shots/map-place-panel.webp` (`map.html#shot-map-place-panel`): local capture, 2026-12-31

## Shots that still show a level word on the map's warning chips ("Warning: rain", 2026-12-31)

The phone's row chip and the region label chips now read "Warning: rain" or "Warning: wind", with no level word. Retake
from production, keeping the file name and figure id, and rewrite the alt text to match:

- [x] `guide/shots/map-phone.webp` (`map.html#shot-map-phone`): the phone warning row
- [x] `guide/shots/warn-places.webp` (`map.html#shot-warn-places`): the region label chips
- [x] `guide/shots/warn-region-label.webp` (`map.html#shot-warn-region-label`): the region label chip
- [x] `guide/shots/warn-where.webp` (`weather-warnings.html#shot-warn-where`): its row chip reads "Amber wind"
