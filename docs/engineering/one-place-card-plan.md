# One place card: the four-day sheet merges into the map card

Owner handoff, 2026-12-23 (`one_place_card/PROMPT.md` + `mock.html`). Base: `main` @ aa35afd.
Status: **draft, under adversarial review**.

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
| D1 | Phone "sheet", with a peek and a swipe up | `MapCallout` is a 266px floating card anchored to the marker | Build the mock: a full-width sheet docked above the peek bar's resting 74px, with a first view and a full view (P3) |
| D2 | Subline "Low water 09:20 (−1.8 m)" | The served height is the height **at the light**, not at low water | Print the served `fitPhrase` verbatim. Never rebuild it so the height attaches to the extreme |
| D3 | "big spring tide, top 14% of the year" | No per-location per-window percentile is served; only Coming up's per-port day ranks | Neither is printed. The kind is not served either (`stripSlotTide` nulls `slot.tide`), and the per-date class can disagree with the topic, which names the whole run. The Spring / King tide **topic** on the same card says it. Reported to the owner |
| D4 | Hourly table goes "if nothing else imports it" | It is the hides' only hour-by-hour forecast, and the card's "Hour by hour ›" opens the sheet | Keep `HourlyComfortTable`; the card draws the selected day's table inline |
| D5 | Not mentioned | The sheet holds the outside-your-sub-regions block (explanation, Edit sub-regions, Pro door) | Move it into the card, under the verdict |
| D6 | Five routes listed | Also: Find on This week (`useFindPicks.pickFindLocation`), the area sheet's rows (`ShellAreaSheet.onOpenSpot`), three buttons in `MapRegionPanel` (247, 330, 393), the shell's own `askOpenInPlan` | All open the map on the place (§5) |
| D7 | Mock's row is solar only | The strip also has astro and aurora nights | Row = every solar window, plus a night where this place has a served rating, plus always the window on screen |
| D8 | A place accepting either water: the nearer | A place wanting HIGH, MID and LOW is always `tideAligned` | `tideMatch` = 100 for it: every water is wanted, and the formula alone would dip to 70 between bands |
| D9 | `tideMatch` for MID "the reference `tideAligned` uses" | That offset needs a second query today | Carry the midpoint offset out of the extremes already fetched (`DualWindowTideData`); no new query |
| D10 | Not mentioned | The sheet's "Plan from <region>" and "Outside your plan" badge | Dropped: Find and the origin picker still set the origin |
| D11 | Delete `TideFitBlock` | It holds the "Next low water on the light" jump | Goes with it. The Tide panel keeps its own jump |
| D12 | `round(...)`, with checkpoints 30 → 96 and 120 → 52 | `round` gives 97 and 53; `floor` gives all six checkpoints | `floor`: the checkpoints are what the owner asked to pin |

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

## 4. Phase 2: the card's content (one PR)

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
   **Stamp:** `Forecast 22 Dec 05:04` from the score row's `evaluatedAt` (added to `buildScoreIndex`), plus the model only
   when the row carries one; `forecastRunAt` does not date the star. Keep `generatedFooter`'s stand-down form. A past window keeps what it draws today.
10. Hides, day mode, high water, aurora, travel day, eclipse line and the rating block keep their behaviour.
11. **Delete:** strip toggle, `stripOpen`, `TideFitBlock` from the card, the bars and caption in `MapSkyBlock`,
    `wf-callout-topics*`, `onOpenSheet`, `onOpenInPlan`, "Show in This week". "Zoom to it" stays on a past window.
12. `MapCallout`'s repaint dependencies change with the content (new async inputs must re-measure) until P3 replaces it.

## 5. Phase 3: the phone sheet (one PR, phone only)

- Replace the anchored card with a full-width sheet docked above the peek bar's resting height. Not a dialog, no
  backdrop, no Back entry: the same contract the card has today.
- First view: head, row, verdict, breakdown, topics, Leave by. Full view: the rest, scrolling inside, up to the clear
  band under the header. A 44px grabber button (`aria-expanded`) and a vertical drag both toggle it; the choice survives
  a window step and resets for a new place.
- The hidden part is `inert`/unmounted in the first view, not merely off screen.
- On selection the map pans the marker into the area above the sheet, once per place.
- The ring stays. `anchorCallout`, `calloutBand` and the placement effects are deleted if nothing else uses them.
- Desktop and tablet unchanged.

## 6. Phase 4: delete the sheet and re-point the routes (one PR)

| Route | New |
|---|---|
| Your places row | `openMap` on the place at its best window; none rated: the map's own window |
| Find on This week | same |
| Area sheet row | same (the area sheet closes, as every door closes the layers) |
| Ask "Open in Plan" (shell and phone peek) | the place at Ask's window; label becomes "Open on map" if "Show on map" is not already beside it, else the button goes |
| Region panel rows (3) | `selectMapLocation` in the current window; the panel closes |
| No map pane (no forecast) | the control is withheld, not dead |

- Delete the sheet's files, `useLocationSheetHandoff`, the handoff in `useMapHandoffs`, `ShellLocationSheet`, the chunk and
  preloads, `sheetSpot`/`sheetWindowKey`, `buildLocationSheet` and helpers only it used, dead CSS and tests.
  Shared-builder assertions move to the builder's own tests first.
- `useSheetLayers` keeps the spot list (`sheetKey`/`sheetScope`), which the handoff overlooked.
- Back, focus return and `MAX_LAYER_DEPTH` re-proved by `back.spec.js`.
- Guide (`map`, `reading-the-forecast`, `your-places`, `getting-started`, `weather-warnings`), landing grep, reference
  docs, `screen-spec.md`, this plan. Screenshots retaken where a local capture can show them; the rest go on
  `landing-screenshots-to-replace.md`.

## 7. Gates for every phase

The five frontend commands or `clean verify`, diff-cover ≥ 90%, the E2E smoke (390 and 1280), an adversarial review of the
diff, CI green and Codex 👍 on the head commit, then squash merge.
