# Four findings from using the live app (sunrise times, cloud wording, empty Lite card, help link)

**Status:** plan, 2026-12-22, reviewed by two adversarial lenses (section 9); approved by the owner to build PR by PR. Found by walking the live app as a Lite reader on desktop; the
screenshots are local only (they show a home location) and are not committed.

**Owner decisions:** a window's time on the card and in the map header is the reader's **postcode** time (2026-12-22).
Section 7 has the rest.

## 1. What is wrong

| # | On screen | Cause |
|---|---|---|
| F1 | Tomorrow's sunrise reads 08:18 on the card and map header, 08:29 in Angel of the North's panel, while the masthead's today reads 08:28 | The card prints `BriefingWindow.eventTime`, the earliest slot anywhere (`PlanWindowProjector.earliestEventTime`). `withScopedSolarTimes` narrows the map's to the scope pool, which was Everywhere. Javadoc on `BriefingEventSummary.earliestEventTime` calls the spread "a few minutes"; it was 10 to 16 |
| F2 | "Clear", Low/Mid/High 0%, above "34% mid-cloud on the horizons" | The bars are the slot's cloud over the place (`MapSkyBlock`). The prose is a region median, taken about 110 km toward and away from the sun when every slot feeding it has horizon samples and over the places otherwise (`BriefingGlossService`). Both are right and neither says which it is |
| F3 | A Lite card says "Maybe" with no place, sky or reason | The verdict is the whole window's (sub-regions Q5, deliberate). The honesty filter empties the slots of a region with nothing rated, so the reader's pool is empty and `picksScopedLine` returns null. The hatch and the spoken "some places stood down" come from score rows, not slots, so the card knows and only its Best row stays silent. **Traced in the code, not on the live payload; reproduce it in a test first** |
| F4 | "What does this do?" sits above the rest of the Drive row | `.wf-guide-why` sets `align-self: flex-start` for column popovers and carries it into the centred `.wf-lens` row |

## 2. F4 and F2: help link and cloud wording (PR 1)

**F4.** The link is a direct child of four rows with the same fault. Give it `align-self: center` under each:
`.wf-lens`, `.wf-hstrip-key`, `.wf-legend-ground-item`, `.wf-filters-chips`. Keep the base rule for the popovers.

**F2.**
- `MapSkyBlock`: a caption `Cloud overhead` above the Low, Mid and High bars, drawn only with a cloud bar. The bars are
  a three-column grid whose rows are `display: contents`, so the caption spans `grid-column: 1 / -1`, at
  `var(--side-k, 10px)`. Rain is set apart by a small gap so it does not read as captioned.
- The borrowed regional prose changes its kicker from `<region> sky · ` to `<region> overall · ` in its three places
  (`LocationSheetRow.jsx`, and twice in `MapPlaceBody.jsx`), through one helper. Not "Across": region names include
  "The Lake District", and the canned prose already opens "Conditions across this region". It must not say "horizon",
  because the figures are not always horizon figures.
- The gloss prompt is **not** touched, so no prompt regression or Sky Eval gate applies.

**Tests:** caption with cloud bars, absent with rain alone and with `headerOnly`; the kicker in all three places and in
the button's accessible name; link and row centres within 1 px in a real browser at 1280 and 768. Existing pins to
update: `LocationSheetRow.test.jsx`, `MapCallout.test.jsx`, `MapPlaceBestBet.test.jsx`.

## 3. F3: the empty Lite card (PR 1)

For a shaped card with an empty pool:

| Reader | Best row |
|---|---|
| No sub-regions chosen (`allowedIds` empty) | none, as today; the strip's foot offers Choose |
| Has sub-regions, but none of their places is in the current scope (away origin) | none, as before this PR |
| A woodland place of theirs, dropped from a sky window, is rated | none, as before this PR |
| Otherwise, stood ground in frame | the existing words, `some places stood down` or `stood down by the weather`, as its sibling cards say |
| Otherwise, no stood ground | `Best  Nothing rated in your sub-regions` |

- One flag, `emptyPicksRow`, says whether an emptied pool may be spoken for. "In scope" is the origin gate's own rule
  (`gateSpotsByOrigin`) over the locations list, not the slots, which the honesty filter empties. It goes inside the shaped-only spread in `windowFirstCards.js`, then through `windowFirstStrip.js`'s
  descriptor and the PropTypes. Pro, Admin and flag-off cards stay the same objects.
- `heatCardView.bestView`'s stood test needs `poolTotal > 0` today; let a shaped card with picks through as well.
- The printed words are in the accessible name exactly once (WCAG 2.5.3), in every row of the table.
- The verdict word is unchanged: sub-regions Q5 made it free. The Map is unaffected (it calls `bestReachLine` only
  with a pick or a withheld one).
- This reverses "Lite sub-region bodies are unchanged" and "draws no Best row at all. Deliberate." Amend
  `screen-spec.md` section 4 (**with measured heights at 320, 390 and four columns**), `rest-line-plan.md`,
  `plan-tab.md` and the `bestReachLine` Javadoc.

**Tests:** each row of the table, Pro, picks with a pool and none rated, picks that are all woodland (dropped from a
window with any sky slot, unrated and rated), an origin with and without a pick, scores still loading; the spoken
sentence each time. `windowFirstCardsSteps.test.js` pins the key list.

## 4. F1: whose sunrise is it? The rule

| Surface | Time printed |
|---|---|
| This week card, and everything that repeats it (its lanes, Find, the plan-conflict line) | The base's: home, or the away origin |
| Map with no place selected: header, menu, tooltip, peek, panels, tide strip label | The base's |
| Map with a place selected: all of the above, and the callout, its strip and the rating line | That place's own |
| Leave by, location sheet | The place's own (unchanged) |
| No postcode, or the light failed | The card's named best place's own time, else the served time. The map uses the same value |
| Light still loading (10 s at most, and again after a postcode change) | The card's time is blank with its space held, so it never shows one minute and then another. The map's window control, menu rows and peek rows hold the space too |
| Map tooltip on a place that is not the selected one | That place's own time, else none |
| Whether a window is over | Unchanged: the served earliest instant plus the afterglow |

- **Change the time once, where the row is made, not in each reader.** Review found about ten readers of `card.time`
  and `row.time`, and none sorts, keys or expires on it. A second field would leave some of them behind.
- `eventIso`, Leave by, warnings, expiry and tide **heights** never read the base's time. A tide height already sits
  beside a scoped time that is not its station's own minute (`mapScopedTime.js`), so its label follows the header.
- A filler row (`served: false`, not past) with no time stays without. One with a lent time takes the base's, so it does
  not keep another place's minute beside base-time rows (*amended after the PR 3 review*).
- Night windows are untouched.
- On desktop and tablet, opening a card selects its best place, so the header then shows **that place's** minute, not
  the card's. That is the rule working: the place on screen is the one to set an alarm by.

## 5. F1 backend: light for the forecast days (PR 2)

`GET /api/user/settings/light[?origin=]` gains `days: [{date, sunrise, sunset}]`, UK `HH:mm`, from
`today - ForecastHorizon.MAX_PAST_DAYS` to `today + RunType.FORECAST_HORIZON_DAYS` (the map's oldest and furthest
dates). The existing fields do not change.

- Built in `TodaysLightService` from the same coordinates and the injected `Clock`. A day with no sunrise or sunset is
  left out. No geocoding, no Claude call.
- It stays under `/api/user/settings`, never on `/api/briefing`: the times come from a postcode and the briefing is
  ETag-shared. `HttpCachingConfigTest` already pins the path, with and without `origin`.
- **Tests:** dates and count around a UK midnight and across both clock changes; today's entry equals the top-level
  pair; an origin uses the base's coordinates; 204 with no postcode; the JSON shape.
- **Docs:** `api-endpoints.md`.

## 6. F1 frontend: use it (PR 3, after PR 2 is merged)

- One pure helper, `utils/baseLight.js`: `baseTimeFor(light, date, targetType)` returns `HH:mm` or null, by lookup only.
  A body without `days`, or a Rewind date outside them, falls back by itself.
- **Plumbing.** Today home's light reaches only the shell and the away light only the masthead; the map pane gets
  neither, and cards are built in `WindowFirstBriefingContext`. Choose the base light **once**, where the cards are
  built, and publish it from there, so each request is made once. The strip's own `light` prop stays home's, for the
  "gone" note. Home's time must never print while an away origin's light is loading or has failed.
- `useTodaysLight` returns `undefined` both while loading and after a failure; it must tell them apart.
- **Card:** `headFields.time` takes the base's time by section 4's order.
- **Map:** the pass that is `withScopedSolarTimes` sets each solar row's `time`: selected place, base, card value, then
  today's scoped time. Keep unchanged rows as the same objects and check no effect re-runs because a selection
  re-made the list.
- The menu's golden and blue hour name their place whenever no place is selected.
- **Built (PR 3):** the location sheet's last-resort clock was `card.time`, so it now reads the served instant instead
  (`eventIso`; an away cell carries `awayEventIso`, which warnings do not read), and prints no time when there is none.
  Away cells get the base time from
  `withBaseTimes`. A served map row already holds the card's value, so "today's scoped time" now reaches only past rows.
- Correct the "nothing a reader could see" Javadoc on `earliestEventTime`.

- **After the PR 3 review:** the request has a 10 s timeout; a failure is retried on the next focus or visibility event
  (no timer); a failed refetch keeps the earlier answer's `days`, with today's pair taken from them (no civil times);
  the answer is keyed on the settings version as well as the origin, never on the day.

**Tests:** each row of section 4's table for Pro and Lite; an away origin while its light loads and after it fails;
selecting and closing a place; a past window; a filler row; Find matching the printed time; expiry unchanged with a base
15 minutes later than the earliest place. One E2E smoke check that the card and the unselected map header agree, with
the light held back first. The watched lane is checked in a unit test (`baseLight.test.js`): the seeded fixture serves no
watched date with a window plan in the pinned week.

**Docs:** `screen-spec.md` section 5, `architecture-decisions.md` (rewrite sixth-class member (e) and its surface list),
`map-tab.md`, `plan-tab.md`, and the guide wherever it explains a card's time.

## 7. Decided

1. A Lite "Maybe" earned outside the reader's sub-regions stays, with section 3's line under it.
2. Words: `Cloud overhead`, `<region> overall · `, `Nothing rated in your sub-regions`.
3. The two were put to the owner on 2026-12-22 as defaults with the go-ahead to build ("Across" became "overall" in
   review, after that). Either can still be changed.

## 8. Order and gates

PR 1 (F4, F2, F3), then PR 2, then PR 3, then PR 4 (section 10), each through the standard cycle in `CLAUDE.md`: Sonnet builds, the planner
reviews, CI and Codex pass. All need a `changelog.d/` entry. PRs 1, 3 and 4 need the UI adversarial review and a browser
check at 320, 390, 768 and 1280. PR 3 touches the map header, so rebase after any open PR on `MapView` has merged.

**Out of scope:** the identical regional prose on every Lite place (the Pro split working as designed), the Ask and
digest wording, and any prompt change.

## 9. What the review changed

- F1 first added a second `clockTime` field for a named list of readers. The list missed the lanes, Find, the conflict
  line, the callout, the tooltip and the rating line, so the time is now set once at source.
- The plan claimed the callout printed the place's own time. It prints the scoped time.
- The base light had no route to the map, and filler rows would have gained times.
- The PR 3 reviews: a request with no timeout would have blanked every time for good; one failed refetch dropped the
  day's base times; a changed postcode left the old home's time up; the tooltip printed the selected place's minute
  under another's name; filler rows kept the earliest place's time; the map's time shifted as it arrived.
- F3 said the card could not tell that places were stood down. It can, so it now says so in the existing words.
- F4 was in four rows, not one.
- The PR 1 review found two readers for whom "Nothing rated in your sub-regions" was false: one planning from a region
  holding none of their picks, and one whose rated woodland place a sky window drops. Both now get no row (section 3).

## 10. PR 4: four more from the Pro walk-through (owner, 2026-12-22)

| # | On screen | Cause | Fix |
|---|---|---|---|
| F5 | The Map's List prints "Open on map" over the next card's name, on all 72 cards | `.wf-sheet-list` is a grid with a limited height, so its auto rows collapse to `.wf-spot`'s `min-height: 78px`; the content is 104px (measured live, Chrome, 1401px wide) | Rows take their content's height (`grid-auto-rows: max-content`), in the two-column phone layout too |
| F6 | "Why it's the best bet" opens with regional prose calling conditions unsuitable, above the place's own promise of vivid colour | The section always prints the region gloss first, then the place's write-up | With an own write-up, show that alone. The gloss is the fallback when there is none |
| F7 | Thrunton Wood, one sunset: 13°C and 18.3 mph in the panel, 7°C and 9.2 mph in the four-day sheet | The panel reads the briefing slot; the sheet's `comfortRows` reads the forecast row, generated 05:04. That the row is merely older is **not confirmed** | The sheet reads temperature and wind from the slot when there is one, else the forecast row. Never mix sources in one line: "feels like" and wind direction print only from the source of the figure beside them |
| F8 | Topic icons in the window menu overlap and the last is clipped | The row is a fixed four-column grid and its last column is too narrow for a wave plus two icons | The column fits its icons without moving the score column between rows; cap the icons if 320px cannot hold them |

- First confirm F7: compare the two sources' units, hour and run time for one place in tests or a local fixture. If the
  hours or units differ, that is the bug to fix, and the source switch is wrong.
- F6 changes Fell F5g's owner-agreed section; the owner approved PR 4 with the problem described, not this exact fix.
  Say so in the PR body.
- **Tests:** F5 and F8 in a real browser at 320, 390, 768 and 1280 (no card's content taller than its box; no icon
  outside its cell), added to the E2E smoke; F6 with both texts, each alone and neither; F7 with slot and row, each
  alone, and a slot missing wind.
- **Docs:** `map-tab.md` (the best-bet section, the List), `plan-tab.md` (the sheet's facts), `screen-spec.md` where it
  describes them.
- **Built in PR 4a (2026-12-23): F5, F6, F8. F7 follows as PR 4b and is untouched.**
  - **F5 (reproduced in Chrome 159 at 768 and 1280):** cards 78px with 104px of content, 9 of them spilling over another card; fixed with `grid-auto-rows: max-content` (then 115px, no spill). On a phone the list is in a bottom sheet that scrolls as a whole, so the fault does not occur there.
  - **F6:** as above. A blank own summary was already nulled by `buildScoreIndex`, so the section and the reason button agree without new code; tests pin it. The location sheet (`locationSheet.js`) already prints one of the two, so it needed no change.
  - **F8 (measured, differs from the plan):** in Chrome the icons did not leave their cell or the menu. They touched (no gap, the big-seas wave against the tide emoji), and the score column moved by up to 58px between rows, because each row is its own grid. The clipping the owner saw was not reproduced. Fix: one box per icon (1.4em, 2px apart) and one topics-column width per list (the widest row's count, at most seven). The menu is 504px at every width it is drawn (640px and up; a phone has no dropdown), so no cap was needed.
- **Built in PR 4b (2026-12-23): F7.**
  - **The trace:** there is no unit, height, hour, day or gust difference in the code. The panel reads the briefing slot,
    rebuilt with every briefing; the sheet read the slim forecast row, which can keep its nightly fetch's weather. The two
    are different Open-Meteo fetches. A lock test (`BriefingSlotWeatherAgreementTest`) pins that one response gives the
    same temperature, wind speed, direction and rain chance through `BriefingSlotBuilder` and through
    `OpenMeteoResponseParser.extractAtmosphericData`.
  - **Not proven:** that the forecast itself moved as far as 13°C against 7°C and 18.3 against 9.2 mph. A wrong stored
    grid cell for that place would also explain it and has not been ruled out. The source switch is not claimed to fix
    the cause, only that the two surfaces now print one set.
  - **Built:** the slot serves `windDirectionDegrees` and `precipitationProbabilityPercent` (nullable; the briefing request
    already asked for both). The sheet's comfort rows use the slot when it has temperature and wind, else the row, never a
    mix. When the slot supplied them the "Forecast generated" footer is not printed, because
    `forecastRunAt` dates neither those figures nor reliably the star shown (`plan-tab.md`, "The sheet's facts"). It does
    date the row's own stand-down, so a stand-down reads "Not evaluated by Claude in the {time} forecast run, due to …"
    rather than standing undated under newer, possibly dry, figures.
- **Not in PR 4:** why the region text said "unsuitable" of a region whose places mostly rate 4 stars. The gloss prompt
  already says to let the ratings stand, so that is a prompt question with its own review.
