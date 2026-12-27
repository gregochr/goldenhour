# Sky symbols (SK1–SK2)

Owner request, 2026-12-01: Met Office-style weather symbols for each sunrise and sunset, so a
**Poor** (for the camera) morning that is actually clear reads as clear. A bonus feature; keep it
small. Design handoff: `design_handoff_sky_symbols` (README, `Sky Symbols.html`, `sheet.png`).

Two PRs, no feature flags.

## SK1 — server: one `sky` value per slot

- `model/SkyCondition` (enum) with a pure `static SkyCondition of(BriefingSlot.WeatherConditions w)`.
  Null weather → null. First match wins:

  | Sky | Rule |
  |---|---|
  | THUNDER | WMO 95–99 |
  | SNOW | WMO 71–77, 85–86 |
  | SLEET | WMO 66–67 |
  | RAIN | WMO 61–65, or precipitation ≥ 1.0 mm |
  | SHOWERS | WMO 80–82 |
  | DRIZZLE | WMO 51–57, or 0 < precipitation < 1.0 mm |
  | FOG | WMO 45/48, or visibility < 1000 m |
  | MIST | visibility 1000–4999 m |
  | HIGH_CLOUD | low < 20, mid < 30, high ≥ 40 |
  | CLEAR | effective cover < 10 |
  | MOSTLY_CLEAR | < 30 |
  | PARTLY_CLOUDY | < 70 |
  | CLOUDY | ≤ 90 |
  | OVERCAST | > 90 |

  Effective cover = max(low, mid, high × 0.5). Null `weatherCode` skips the code tests; null
  precipitation counts as 0. Thresholds are named constants in the enum (a first cut, to be tuned
  after a fortnight of the owner's mornings).
- Served as a **derived** read-only property on `WeatherConditions` (`@JsonProperty("sky")`), not a
  record component. Because `weather` is `@JsonUnwrapped`, it lands on the slot as `slot.sky`. Being
  derived, briefings already in `daily_briefing_cache` serve it with no rebuild, and the cache
  round-trip ignores the written key (`ignoreUnknown`). Both mappers are pinned by a JSON test.
- Weather, not a rating: not stripped for Lite, not touched by `LitePickShaper`.
- Ask does not read it yet.
- Docs: `reference/plan-tab.md` (a short "Sky condition" section), `reference/api-endpoints.md`
  (the `GET /api/briefing` entry notes `sky`).

## SK2 — client

Reads only the served `slot.sky` (and the slot's served weather numbers for the place panel's
bars). Nothing re-derives a sky from cloud figures on the client.

1. **`components/shared/SkySymbol.jsx`** — our own SVG drawings (sun, cloud, drops, flakes, bolt,
   fog lines; the handoff's shapes, never Met Office artwork), one inline `<svg>` per use (no shared
   `<symbol>` ids). Props: `sky`, `night` (moon variants for CLEAR and MOSTLY_CLEAR; no surface
   uses it yet, since every SK2 surface is solar only), `size`, `label`. With `label` it is
   `role="img"` + `aria-label`; without, `aria-hidden` and the caller puts the word beside it.
   Unknown or null `sky` renders nothing. Colours are new tokens in `index.css`'s `@theme static`
   block (a plain `@theme` token unreferenced by scanned classes is pruned): `--color-sky-sun`,
   `-cloud`, `-cloud-dark`, `-rain`, `-snow`, `-bolt`, `-moon`, from the handoff's values, applied
   by whole-name classes (`.sky-sun { fill: var(--color-sky-sun) }`), never a runtime-built name.
   There is no light theme. `utils/skyCondition.js` holds `SKY_LABEL` (the 14 words), `WET_SKIES`, and
   the card helpers below.
2. **Spots carry `sky`.** `buildWindowSpots` (`utils/windowFirstSpots.js`) copies `slot.sky ?? null`
   onto each spot. `buildSlotIndex` (`utils/locationSheet.js`) adds `sky`, `lowCloudPercent`,
   `midCloudPercent`, `highCloudPercent`, `precipitationMm`, `temperatureCelsius` and
   `windSpeedMs` (the wire names), each `?? null` so a slot without weather never draws a 0 bar.
   `locationSheet.test.js`'s whole-entry `toEqual`s are updated; a null-weather slot is tested.
3. **This week card** (`WindowFirstHeatStrip.jsx`):
   - `commonSky(pool)` over the card's existing pool (the spread's within-reach, Lite-pick-shaped
     set): the most frequent non-null `sky`; a tie goes to the sky earliest in the server's
     precedence order (wet before dry, so a tie never hides rain). Its share is rounded to tenths
     of the places with a sky: `N in 10 places` when at least 10 places have one, else
     `N of M places` (a tenth of three places would overstate). Null when no place has a sky.
   - A new full-width row (`grid-column: 1 / -1`, like `.wf-hc-sprow`) under the value grid:
     `[symbol] Clear · 9 in 10 places`, mono 11 px, one line, the share clause ellipsised if a
     card is too narrow (measure "Partly cloudy" at 320 px). It is `aria-hidden`; the card's
     comma-joined accessible sentence gains a clause, `clear sky at 9 in 10 places`.
   - **Alignment.** The row is always reserved (empty and aria-hidden when the card has no sky,
     as the topics row is), so neighbours keep one baseline. The clear line is the card's last
     element, so it only grows the card's tail.
   - The named pick gets its own small symbol before its name (with the tide wave as today):
     `bestReachLine` (which rebuilds `card.bestReach` field by field) returns `sky: best.sky ?? null`,
     and the symbol shows only when `!bestStood && !facts.best.muted && !facts.best.beyond`. Its
     sky word joins the accessible sentence.
   - **Blanked regions have no slots** (`BriefingHonestyFilter.fullRewrite` empties them), so a
     window whose regions were all stood down by triage has no sky: no row, no line, no symbol in
     the sheet or panel for those places. Accepted for SK2; a sky on blanked regions would be a
     server follow-up if the owner wants it.
   - **The clear line.** When `card.verdict === 'STAND_DOWN' && !card.away &&
     card.blankedReason == null` (a rated Poor; a blanked card says "unsettled" or "fog", and
     `stoodHere` is true on Maybe cards too, so neither is used), its common sky is CLEAR or MOSTLY_CLEAR, and no place in the pool has a
     wet sky (`WET_SKIES`: DRIZZLE, SHOWERS, RAIN, SLEET, SNOW, THUNDER), one closing line after the
     last aligned row: "Not one for the camera, but a lovely clear morning." (sunset: "… evening.").
     Plain sans 12.5 px, `--color-plex-text-secondary`, aria-hidden, and its words join the
     accessible sentence. Never on Maybe or better. New testids join the 2.5.3 word test's
     `visible` list (`WindowFirstHeatStripLabelInName.test.jsx`).
   - **Height (screen-spec §4).** The row costs 20 px per card, the line about 18 px on the cards
     that carry it. Re-measure the §4 phone targets at 390×844 and amend `screen-spec.md` §4/§6 in
     this PR with the new row and its height.
4. **Place panel** (`MapPlacePanel` / `MapPlaceBody`, solar events only): a header line
   `[symbol] Clear at sunrise`, then time · temperature · wind (existing formatters), then four thin
   bars LOW / MID / HIGH (%) and RAIN (mm, full bar at 5 mm) from the same slot entry. On the K6
   side-column scale (`screen-spec.md` §K6: labels `--side-k`, values `--side-val`); bar radius 0
   or 4 px (`--r-badge`). On a phone the panel is `MapCallout` under its max-height ceiling; the
   block scrolls inside it. Nothing shows for a night event or a missing slot. On a hide
   (`comfortDay`), whose comfort block already prints temperature and wind, the header line only.
5. **Four-day sheet** (`LocationFourDaySheet.jsx`): an aria-hidden symbol plus an `sr-only` sky
   word in each row's title (the file's own glyph convention, as its stars do), before the event
   word.
6. **Not on map markers.**
7. **Licensed derivation.** In `reference/architecture-decisions.md` "Backend-heavy", the
   **reach-scoped** class (beside `bestReachOf` / `spreadRowState`) gains `commonSky` (mode,
   tie-break, share) and the clear-line predicate, and the S5b-1 list of pool readers that read
   "the reader's own places only" gains `commonSky`. The client's precedence order and
   `WET_SKIES` are twins of the server's `SkyCondition` order, noted like the `NAMED_FLOOR` twin
   and pinned by a test. Leave the Map classes' member counts alone. `screen-spec.md` §3 gains a
   "Sky symbol" shared pattern (own SVG; a word beside it or an accessible name; never on map
   markers). `reference/plan-tab.md` and `reference/map-tab.md` describe the new rows.
9. **Verification.** Phone first at 390 × 844, then desktop: a Poor-but-clear card and a Maybe
   high-cloud card, screenshots of each.
8. **User guide.** `landing/guide/reading-the-forecast.html` gains a "Sky symbols" section (the set,
   and "Poor is about photography, not the weather"); `this-week.html` describes the sky row and
   the clear line. `reading-the-forecast.html`'s contents list gains `#sky`; the guide's verdict
   word is "Poor". Illustrative `sky` values go into `frontend/scripts/guide-shots/mock-data.mjs`,
   and every shot that shows cards is retaken (`this-week-top`, `this-week-phone`,
   `this-week-days`, `this-week-warning`, `quiet-days`), plus `map-place-panel`; recheck their crop
   heights, `.anno` pins and alt text (`landing/guide/map.html` describes the panel's contents), and
   each retaken caption says "Example forecast." (`website-editorial-guide.md`).
