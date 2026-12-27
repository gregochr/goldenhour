# One place card: the four-day sheet merges into the map card

Owner handoff, 2026-12-23 (`one_place_card/PROMPT.md` + `mock.html`). Base: `main` @ aa35afd.
Status: reviewed adversarially (three reviewers, 2026-12-23), findings folded in below; approved by the owner.
Phase 4 (the sheet deleted, every route on the map card, public copy) built 2026-12-23 on branch `opc-p4`.

## 1. Decisions already made by the owner

- The four-day sheet (`LocationFourDaySheet`) is deleted. The map card is the only place view.
- The card gains: a row of the place's windows (replacing "Every event here"), the star breakdown, this window's topics
  with icons under the verdict, Red Sky / Golden Hour / **Tide match** bars, blue and golden hour, one conditions block,
  the forecast stamp.
- The card loses: "Four days here", "Show in This week", `TideFitBlock`, the Low / Mid / High / Rain bars.
- Leave by stays the one amber action, last on the card (on the phone: last in the first view).

## 2. Where the handoff and the code disagree, and what we do

| # | Handoff | Code | Decision |
|---|---|---|---|
| D1 | Phone "sheet", with a peek and a swipe up | `MapCallout` is a 266px floating card anchored to the marker | Build the mock: a full-width sheet docked above the peek bar's resting 74px, with a first view and a full view (P2) |
| D2 | Subline "Low water 09:20 (−1.8 m)" | The served height is the height **at the light**, not at low water | Print the served `fitPhrase` verbatim. Never rebuild it so the height attaches to the extreme |
| D3 | "big spring tide, top 14% of the year" | No per-location per-window percentile is served; only Coming up's per-port day ranks | Neither is printed. The kind is not served either (`stripSlotTide` nulls `slot.tide`), and the per-date class can disagree with the topic, which names the whole run. The Spring / King tide **topic** on the same card says it. Reported to the owner |
| D4 | Hourly table goes "if nothing else imports it" | It is the hides' only hour-by-hour forecast, and the card's "Hour by hour ›" opens the sheet | Keep `HourlyComfortTable`; the card draws every served day (`hourlyDaysOf`), the selected day first, in day mode too. On a night: the sentence "Comfort forecast covers daylight hours" with the tables under it |
| D5 | Not mentioned | The sheet holds the outside-your-sub-regions block (explanation, Edit sub-regions, Pro door) | Move it into the card, under the verdict |
| D6 | Five routes listed | Also: Find on This week (`useFindPicks.pickFindLocation`), the area sheet's rows (`ShellAreaSheet.onOpenSpot`), three buttons in `MapRegionPanel` (247, 330, 393), the shell's own `askOpenInPlan` | All open the map on the place (§5) |
| D7 | Mock's row is solar only | The strip also has astro and aurora nights | Row = every solar window, plus a night where this place has a served rating, plus always the window on screen |
| D8 | A place accepting either water: the nearer | A place wanting HIGH, MID and LOW is always `tideAligned` | `tideMatch` = 100 for it: every water is wanted, and the formula alone would dip to 70 between bands |
| D9 | `tideMatch` for MID "the reference `tideAligned` uses" | That offset needs a second query today | Carry the midpoint offset out of the extremes already fetched (`DualWindowTideData`); no new query |
| D10 | Not mentioned | The sheet's "Plan from <region>" and "Outside your plan" badge | Dropped: Find and the origin picker still set the origin |
| D11 | Delete `TideFitBlock` | It holds the "Next low water on the light" jump | Goes with it. The Tide panel keeps its own jump |
| D12 | `round(...)`, with checkpoints 30 → 96 and 120 → 52 | `round` gives 97 and 53; `floor` gives all six checkpoints | `floor`: the checkpoints are what the owner asked to pin |
| D13 | Not mentioned | The sheet listed every window's weather warnings at once | Dropped: the card shows the warnings of the window on screen, one window at a time |

## 3. Phase 1: backend `tideMatch` (one PR)

- `TideDerivation.tideMatch` (Integer, 0–100, nullable), computed in `TideFactDeriver`:
  `floor(100 · cos(π/2 · min(|Δ|, 186) / 186))` (D12), Δ = minutes to the nearest wanted water:
  HIGH → `nearestHighTideTime`; LOW → `nearestLowTideTime`; MID → nearest bracketing midpoint; several wants → the
  smallest |Δ|; all three → 100. A want with no extreme is skipped; none usable → null. Not gated on `tideAligned`.
- Relayed through `TideResult` → `BriefingSlot.TideInfo` → `LocationTideFact`, `@JsonInclude(NON_NULL)`. Old cached
  briefing JSON has no field and reads null.
- LITE: null in `TideInfo.forLite()` and `LocationTideFact.forLite()`; check `ServedBriefingAssembler.stripSlotTide`.
- LITE also stops receiving `BriefingSlot.skyRating` (nulled in `BriefingSlot.forLite()`): beside `claudeRating` it is the
  Pro star breakdown. Its two client readers are already locked for LITE.
- `DualWindowTideData` gains the midpoint offset and keeps a two-argument constructor.
- Timing only. Never read from height, level, size or lunar fields.
- Tests: checkpoints 0/30/50/60/120/186/400 → 100/96/91/87/52/0/0;
  before = after; MID; {HIGH, LOW}; all three; inland null; a missing extreme; no extra repository call for MID; LITE
  bodies at controller level carry none; reflection completeness tests updated; Pro body gains only this field.
- Docs: `api-endpoints.md`, `roles-and-gating.md`, `architecture-decisions.md` (two axes), changelog.

## 4. Phase 2: the phone sheet's shell (one PR, phone only)

First, because the new content does not fit the 266px anchored card. It carries today's content.

- Full width, `bottom: var(--psh)`, z 1350, above the peek bar (74px, z 1120, unchanged). Not a dialog, no backdrop, no
  Back entry. `handlePeekPress` still clears the selection, so an open peek section and the sheet never coexist (D-7).
- **First view** (capped near 55% of the pane): head and Leave by fixed, the middle scrolls. It holds the verdict, weather
  warnings, travel day, aurora level, High-water lead, topics and the outside-picks state. On a past window the rating
  block and "Zoom to it" stand where Leave by would. **Full view:** everything else, up to the header band.
- A 44px grabber button (`aria-expanded`), a drag on the grabber and head only (`touch-action: none` there), and a real
  "More about this place" button. The choice survives a window step and resets for a new place. The rest is unmounted
  while collapsed; focus inside it moves to the grabber. × stays (the mock omits it; nothing else visible closes it).
- Escape closes the card, as now. Opening a place on the phone closes any drilldown it would cover.
- **The marker stays visible.** Reuse `MapPlacePanel.attemptPan`'s logic (waits for `flyInFlightRef`, re-checks on
  `moveend` and `CAMERA_FIT_EVENT`) as a shared hook with a bottom obstacle = first-view height + `--psh`; door fits and
  `askInset` take the same bottom inset. E2E at 390 and 320: a door opens a place and its ring is above the sheet.
- Short landscape phones (≥ 640px wide) get `MapPlacePanel`, as today.
- Delete `anchorCallout`, `calloutBand` and the placement effects if nothing else uses them. One shared head for sheet and
  panel (jscpd's ceiling is 0.5%). Desktop and tablet unchanged.
- Tests that pin the old card: `mapCalloutClampCascade`, `mapCalloutVerdictWrap`, `uiControlsU2Css`,
  `mapChromeZLadderCascade`, `map-place-panel.spec.js`. Prune `eslint-suppressions.json`, never add to it.

## 5. Phase 3: the card's content (one PR)

`MapPlaceBody` is 900 lines, so new blocks are new files under `components/map/place/`, with view-model logic in
`utils/placeCard.js` (pure, tested).

Order: head → window row → verdict → warnings → breakdown → topics → (rating block on a past window) → reason or best-bet
section → scores → light → conditions → stamp → actions.

1. **Head line:** `Region · Subject · Dark sky N · 42 min` (drive omitted when unmeasured). The facts row goes.
2. **`PlaceWindowRow`:** cells per D7, in `evRows` order, `Thu ☀` / `Thu ☾`; night cells use the astro/aurora word. Each
   shows stars or the served word (`unratedSlotWord(slotVerdictOf(...))`, `…` until known). Outside picks and hides: `—`
   with a spoken reason; a travel day: the away word, no score lookup, never the dot; past: `pastUnratedWord`. `aria-current="true"` on the
   window on screen, scrolled into view (the row only, never the page). Amber dot on the highest-rated upcoming solar
   window, earliest on a tie, only when more than one is rated (a max over one is no comparison, today's rule); its accessible name says "best here". ‹ › step
   through the row's own cells and are `aria-disabled` at the ends. All targets ≥ 44px. `onSelectEv(row)` is the only write.
   Focus stays on the pressed control; `useRowFocusRescue` covers a cell that leaves the row.
3. **Selection survives a step.** The card is fed by `selectedLoc`, not the filtered set; prove it. If the place is hidden
   by a filter in the new window, the card stays and says "Not rated in this window" only when it truly has no rating.
   A place that is rated but filtered shows its rating.
4. **Verdict:** pill, word, `sunrise Thu 08:30 · medium confidence` (slot confidence; omitted when null, unrated, past or night; no horizon fallback).
5. **Breakdown** (`starBreakdown({rating, skyRating, aligned, coastal})`): non-null only for a coastal place with
   |rating − skyRating| = 1, `aligned === true` and sky ≥ 4 for +1, `aligned === false` for −1. The slot's own
   `claudeRating` rides the index beside `skyRating` and must equal the printed rating, because the rating and the
   sky come from two payloads that can be a generation apart. Copy: `4★ sky · tide on the light +1` when `onTheLight`,
   else `4★ sky · the tide it wants +1` (a MID or any-tide place has no high or low water on the light);
   `4★ sky · tide badly timed −1`. Null for LITE.
6. **Topics:** `filterCalloutTopics` once, with `TopicIcon`, plain text, one style on both variants. The marks list
   (`MapPlaceTopics`) stays only for a mark whose type is not already in the topics line, so nothing prints twice.
7. **Reason:** plain paragraph, no longer a button. The phone's line clamp goes, since nothing opens the rest.
8. **Scores (Pro/Admin):** `ScoreBar` ×3; `ScoreBar` gains metric `tide` with a flat `--color-tide` fill, never the ramp.
   Subline = `fitPhrase` alone (D3). Tide match shows on an unrated window too, with no other bar: tide needs no score. LITE: one `ProUpsellDoor`, solar windows only, not for a hide or outside
   picks. Nothing for a night.
9. **Light:** `lightWindows()`. **Conditions:** `Partly cloudy overhead` + one line from the slot via `comfortReading`;
   seas and any other badges `LocationSheetFacts` drew (dust, inversion, surge…) keep their text and gates.
   "overhead" follows only a cloud or clear word, never Fog, Rain, Drizzle, Snow…
   *2026-12-24: superseded. A cloud or clear sky now prints no word or symbol and "overhead" is gone; only rain,
   showers, drizzle, sleet, snow, thunder, fog and mist are named (`reference/map-tab.md`). The tide line also lost
   its height.*
   **Stamp:** `Forecast 22 Dec 05:04` from the score row's `evaluatedAt` (added to `buildScoreIndex`), plus the model only
   when the row carries one; `forecastRunAt` does not date the star. Keep `generatedFooter`'s stand-down form. A past window keeps what it draws today.
10. Hides, day mode, high water, aurora, travel day, eclipse line and the rating block keep their behaviour.
11. **Delete:** strip toggle, `stripOpen`, `TideFitBlock` from the card, the bars and caption in `MapSkyBlock`,
    `wf-callout-topics*`, `onOpenSheet`, `onOpenInPlan`, "Show in This week". "Zoom to it" stays on a past window.
12. **`TideFitBlock.jsx` itself survives until phase 4** (`LocationSheetRow` imports it).

Added by the review:

- **Step keeps the filters.** `applyEvRow` resets the saved star floor and the unrated / stood-down toggles whenever the
  event type changes, so nearly every › would wipe them. The row calls `selectEvRow` with `{keepFilters: true}`. The
  map header's own steppers are unchanged. Test: 4★ floor → › → still 4★, still in storage.
- **One word for one state:** `placeCellWord()` shares the verdict slot's precedence, so a cell and the headline never
  disagree (hide "Comfort only", high water "Big seas", travel day, outside picks, loading, retry). Past cells read the
  forecast row the past headline reads. "Not rated in this window" replaces only the served `UNRATED` word once
  `ratingKnown`. A pending night shows as "…" from the start, so › does not change target mid-use.
- **Topics merge by type:** a selected topic's mark detail ("HW 15:42 · 4.4 m") prints on that topic's entry.
- **Outside-picks block and hourly tables** move in here (D4, D5), with their tests; the hourly table's phone-fit CSS moves
  from `.wf-loc-hourly` to a neutral class.
- **Detail fetch:** dust, inversion and surge come from `useForecastDetail`, per place and window. Fetch only when the block
  is on screen (the phone's full view), reserve one line, draw nothing on failure, keep its LITE rules.
- **Focus and announcement:** `useRowFocusRescue` falls back to `closeRef`. A polite line says "Fri sunrise, 3 stars" on a
  step. Arrow names are "Previous / Next window here", since the Ask-stacked panel has its own pick arrows.
- `EclipseSpotLine` sits after Light.
- The guide's `map.html` and `reading-the-forecast.html` text changes here, with the controls it describes.

**Amended 2026-12-26** (`getting-there-placement-plan.md`): an admin's access note is the last block of the card, above
the action; the phone's full view scrolls everything above a pinned action; and the go button names its destination.

## 6. Phase 4: delete the sheet and re-point the routes (one PR)

| Route | New |
|---|---|
| Your places `onOpenPlace` (quiet, unrated or outside-picks places; ≥ 3★ already opens the map) | the map on the place at its best window, else the map's own window |
| Find on This week | same |
| Area sheet row | same. Back no longer returns to the area sheet: accepted, reported to the owner |
| Ask's plan view, shell ("Show in This week") | relabelled "Show on map": the place at Ask's window; keeps the foreign-dialog refusal |
| Ask's plan view, phone peek | `handleSelectAskPick(rank)`: follows the window, opens the card, collapses the peek |
| Region panel's two row types | `closeDrilldown()`, then `selectMapLocation`; no `aria-haspopup` |
| Region panel's "Four days at X" | deleted: it duplicates the first row |
| No map pane (no forecast) | the control is withheld, not dead |

- **A windowless location door must work.** Today `doorFromRequest` drops a focus that has no window. With a location focus
  and no window it returns a place door on the map's own window. Test against a real `MapView` with a stale selection.
- **Out-of-area places** carry their region, so the scope widens as Find over the map does.
- **Best window** is chosen over `mapFindWindows`, only dates the map accepts.
- **Focus return:** Find and area rows pass the Find button as `from`; Your places passes the pressed element. Delete
  `askOpenerRef`, `askSheetReturnRef`, `sheetTabReturnRef`, `sheetFromFindRef`, `askSheetFallback` and the `sheetSpot`
  effect and inputs. Keep `areaFromFindRef`.
- Delete the sheet's files, `TideFitBlock`, `useLocationSheetHandoff`, its channel in `useMapHandoffs`,
  `ShellLocationSheet`, the chunk and preloads, `buildLocationSheet` and helpers only it used, dead CSS and tests.
  Shared-builder assertions move first.
- **Keep:** `wf-loc-rows`, `wf-loc-map`, `wf-sheet-card` (area sheet, spot list), `detailScoreIndex`, `typesByName`,
  `outsideLabel`, `departureWithDay`, `forecastDetailFacts.js`, and `useSheetLayers`' spot list.
- **E2E driven through the sheet today:** `back`, `find`, `ask`, `roles`, `drilldown-plan`, `drilldown-map`, `sheet-weather`,
  `sheet-helpers.js`, `a11y.spec.js`. Port what they assert; do not drop it.
- **Guide:** `map.html`, `your-places.html` (37, 41, 47), `finding-places.html` (59, 61, 67), `planning.html` (51, 81),
  `reading-the-forecast.html` (51), `weather-warnings.html` (66). Keep the id `shot-star-toggle`. Reference docs,
  `screen-spec.md` and this plan. Screenshots a local capture cannot show go on `landing-screenshots-to-replace.md`.

## 6a. Public site copy (owner, 2026-12-23: landing page, user guide and FAQ are all in scope)

Follows `website-editorial-guide.md`: change the sentences that are now wrong or incomplete, never the section around
them; benefits on the home page, mechanics in the guide. **With phase 3** (the features appear then):

- **Home page:** in "Plan around the tides", the Pro sentence says what Tide match adds: how closely each coastal
  location's preferred tide falls to sunrise or sunset, as a score beside Red Sky and Golden Hour. The Red Sky / Golden
  Hour paragraph stays true. The Pro pricing bullet on tides changes only if it can stay true to the guide hub's table
  (`landingPricing.test.js` pins the pair). No new bullet, no control names.
- **FAQ:** "What do the star ratings mean?" gains the coast sentence (sky first; a big spring or king tide on the light can
  add a star to a 4★ sky, a badly timed tide can take one away). "What's the difference between Red Sky and Golden Hour?"
  mentions Tide match, on the coast. The Lite / Pro answers gain Tide match and the breakdown under Pro.
- **Guide:** `map.html#places` rewritten for the new card; `reading-the-forecast.html` gains the breakdown and Tide match; the
  hub's Lite / Pro table gains Tide match.

**With phase 4:** every "next-days sheet" / "four-day sheet" sentence (list in section 6). Images: check
`landing/map-phone.webp` and every `guide/shots/` image that shows the card; retake or list for replacement.

## 7. Gates for every phase

The five frontend commands or `clean verify`, diff-cover ≥ 90%, the E2E smoke (390 and 1280), an adversarial review of the
diff, CI green and Codex 👍 on the head commit, then squash merge.
