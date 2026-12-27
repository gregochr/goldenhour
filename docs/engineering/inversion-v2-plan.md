# Cloud inversion v2: measure the warm layer where the fells are (2026-10-28)

**Status:** Phase 0 and 1a done (§8). Phase 1-pre (location heights) merged (#1520, V201). Phase 1b merged (#1526, V202), with the build-review amendments below the spec revisions. Phase 2 (the clear night) merged (#1528). Phase 3 (summit wind) built and reviewed (2026-10-30; this PR). Phase 4 not planned (§7.5). Phase 5 (shallow seas from the fells: alert at 8, cloud at the viewpoint's height) planned and reviewed 2026-11-03; v2-only recount done and the three owner decisions taken the same day (§4 Phase 5); not built. **Owner decision
2026-10-30: no shadow period.** Phases 1b–3 ship LIVE, each with two safety nets instead: the old score is
still computed and logged beside the new one (so the comparison still happens, after the switch rather
than before it), and a config switch (`photocast.inversion.v2.enabled`, default on) puts the old score back
without a deploy. The original shadow-mode text below is kept for the record and marked superseded.

**Prompted by:** three field tips from a Lake District photographer (roamingthelakes, Instagram, 2026-10-28):

1. *"A cloud inversion forms when the temperature on the ground is colder than the temperature at higher
   elevation. This usually happens following a cold, clear night during a period of high pressure."*
2. *"Choose a mountain summit that's likely to be above the forecast cloud level … viewpoints overlooking
   valleys and lakes."*
3. *"Light winds often favour cloud inversions … Stronger winds can mix the air and break up the cloud
   layer."*

These describe a **radiation inversion**: the ground cools under a clear, calm night, the air in contact
with it cools below the air above, and fog fills the valley under a warm cap. Checked against the code,
the inversion score looks for the warm layer above most viewpoints, measures it from a "surface" that is
probably the fell rather than the valley, never scores the clear night, and may veto the classic fog-sea
morning through its low-cloud gate (§1).

**The constraint the owner set:** improve inversion forecasting without losing valley mist. Mist
(`docs/engineering/valley-mist-plan.md`, built 2026-10-21) was prompted by the River Brathay sunrise on
17 Oct 2026 (Mike Ridley, Facebook: thin mist on the river, the fell behind in sun). Every phase runs
against the mist guards in Phase 0, and §3 lists the coupling rules.

Read §1 and §3 before §4.

---

## 1. What is true today

### 1.1 The inversion score (`service/InversionScoreCalculator.java`)

0–10, from the **event slot** only (`TimeSlotUtils.findBestIndex`: the earliest hourly slot at or after
sunrise, the latest at or before sunset):

| Part | What it reads | Effect |
|---|---|---|
| Moisture | temperature − dew point, via `MoistureScoring.gapScore` | 0–5 |
| Wind | 10 m wind, steps at 1.5 / 3 / 5 m/s | 0–3 |
| Low-cloud deck | `cloud_cover_low`; 25–65% earns 2, else 1 | 0–2 |
| Low-cloud gate | `cloud_cover_low` outside 15–80% | caps at 6.0 |
| Clearance gate | `elevation_m` ≤ `boundary_layer_height` | caps at 6.0 |
| Lapse gate | `temperature_925hPa` (else 850) − `temperature_2m` | < 0 caps at 6.0; < 2 °C or no profile caps at 8.0; ≥ 2 °C allows 10 |

Every score today is a whole number. Bands: NONE < 7 ≤ MODERATE < 9 ≤ STRONG. The prompt's inversion
block appears at 7 or more and **rounds** the score for display (`PromptBuilder` ~654); the hot topic and
`INVERSION_CALC` compare the **raw** score with 9 (`InversionHotTopicStrategy` ~116, ~161;
`TopicDailyLogJob` ~341). The user-message "Measured reversal … ~760m (925 hPa)" line comes from
`appendInversionReversal` (~852), which calls the public `InversionScoreCalculator.reversalCelsius`. The
**system prompt** names "~760m" in its MEASURED REVERSAL guidance (~226–231).

Eligibility (`ForecastDataAugmentor.augmentWithInversionScore`): `elevation_m ≥ 200` **and**
`overlooks_water`. V86 seeds **26 eligible sites from 200 m to 597 m** across the Lakes, the Dales,
Hadrian's Wall and Sutton Bank (e.g. Ashness Bridge 200, Tarn Hows 215, Orrest Head 238, Gummer's How
321, Loughrigg Fell 335, Cat Bells 451, Haystacks 597). Production may have changed since; read it there.

Readers: `slot_atmosphere.inversion_score` (V158) feeds `InversionHotTopicStrategy`, Coming up's "Valley
inversions" and `INVERSION_CALC`. Claude's echo feeds the map badge.

Production requests the **location's own** `lat`/`lon` (`ForecastService` ~170), with `timezone=UTC`.

### 1.2 What the tips expose

1. **The warm layer is looked for above most viewpoints.** 925 hPa is about 760 m (higher under high
   pressure); every eligible site is at 200–597 m. A fog sea seen from those heights sits under a warm
   layer in the lowest few hundred metres, around 975 hPa and 950 hPa, which are not requested.

   The owner's Brathay file (Open-Meteo, 16–20 Oct 2026, 54.431, −3.026, returned elevation 68 m; it
   requests 975/950 too) shows shallow warm layers at 975 hPa that 925 never sees:

   | Hour (UTC) | 975 hPa − surface | 925 hPa − surface |
   |---|---|---|
   | 16 Oct 05:00 / 06:00 | +0.3 / +0.8 | −2.7 / −2.5 |
   | 17 Oct 00:00 | +0.2 | −2.5 |
   | 18 Oct 01:00 / 02:00 / 04:00 / 06:00 | +1.0 / +1.6 / +0.4 / +0.2 (05:00: 0.0) | all negative |
   | 19 Oct 02:00 / 03:00 | negative | +0.6 / +1.7 (925 wind 29–32 mph) |

   ⚠️ **This is illustration, not evidence of a missed morning.** At the slots production reads (07:00 on
   17 and 18 Oct), every level is colder than the surface, and on 18 Oct the raw score is 4 anyway. The
   only 925 hits were warm air arriving aloft on a windy night. The file is a valley floor, not a fell.

2. **The "surface" is probably the fell, by design.** Open-Meteo's returned `elevation` is the 90 m DEM
   height of the requested point, and by default (`cell_selection=land`) `temperature_2m` is taken from a
   model cell of similar height and adjusted to that elevation with a standard lapse rate (**verify against
   the Open-Meteo docs in 1a**). Production requests the fell's own coordinates, so "surface − aloft" is
   measured from the fell top. Above a fog sea the fell sits in the warm cap, and the profile above it can
   show no reversal however good the sea below. This is the biggest problem in the current score and the
   first thing Phase 1a measures.

3. **The clear night is not scored** (tip 1). The score reads cloud only at the event slot.

4. **High pressure is not read**, and should not be (§5).

5. **"Above the cloud" is approximated by boundary-layer height** (tip 2), measured above the model's
   ground and compared with an above-sea-level elevation.

6. **The low-cloud gate may veto the textbook morning.** Valley-mist M0 showed the 2 km model does not
   fill valley fog: the Brathay cell held 0% low cloud all night on 17 Oct while mist lay on the river. On a
   clear-night fog sea the model may show near-zero low cloud, and the gate caps the score at 6. Unproven
   until a fog-sea morning is checked (§8).

7. **Tip 2 also names valleys without lakes.** `overlooks_water` excludes a fell above a dry valley.
   Owner decision, §7.

### 1.3 Valley mist, for contrast (`service/ValleyMistCalculator.java`)

Scores the night-side `MistTrend` slots (T−3h..event for sunrise, event..T+2h for sunset): clear night
0–2 (mean **total** cloud, ramp 10%→60%), calm 0–1.5 (minimum 10 m wind, ramp 2→4 m/s), moisture 0–4
(minimum gap via `MoistureScoring`), cooling 0–1.5, wet ground 0–0.5, confirmation 0–0.5; overcast ≥ 70%
or wind > 4 m/s caps at 3.9. Bands NONE < 4 ≤ POSSIBLE < 6 ≤ LIKELY, FOGBOUND by visibility < 300 m.
Gated on `locations.mist_prone` alone, any elevation (`augmentWithValleyMist`).

On the owner's Brathay file at 07:00 UTC (sunrise 06:41.8 UTC; production reads 07:00): clear 1.63 (mean
cloud 19.25%) + calm 1.50 (minimum 1.79 m/s) + moisture 2.40 (minimum gap 2.0) + cooling 1.50 = **7.03,
LIKELY**. At 06:00 it would read 5.03, POSSIBLE. ⚠️ LIKELY rests on a tie: the cooling term needs the last
night-side temperature not to exceed the first (`>` at `ValleyMistCalculator` ~326), and both are 5.8 °C;
0.1 °C warmer at 07:00 gives 5.53, POSSIBLE. The existing `ValleyMistCalculatorTest.brathay()` uses 06:00
and invented temperatures (its own comment says so).

---

## 2. What is shared today

`MoistureScoring.gapScore` and `MoistureScoring.MAX_SCORE`. Nothing else is read by both calculators.
Mist reads no pressure level, boundary layer, elevation or `overlooks_water`; inversion reads no
`MistTrend` and no `mist_prone`.

They are **chained**, not parallel: `ForecastService` (~245–251) runs `augmentWithInversionScore`, then
`augmentWithValleyMist` on its output. They write separate `slot_atmosphere` columns, hot topics and
prompt blocks, but a site can be both `mist_prone` and inversion-eligible, and then **both prompt blocks
sit in the same user message** and Claude's `mist_potential` echo (map badge, `forecast_score` MIST row,
the Mist hot topic's fallback through `SlotSignals.effectiveMistPotential`) can be swayed by the inversion
block beside it.

---

## 3. Coupling rules (hold for every phase)

1. **Mist's score and band must not move** on any Phase 0 fixture. Each phase runs the Phase 0 guards
   unchanged; a phase that needs to change one is out of scope and comes back to the owner.
2. **`MoistureScoring` is frozen** for this series. If inversion needs a different moisture curve it gets
   its own.
3. **No shared "fog-formation core" with shared weights.** An earlier draft (outside the repo) proposed one
   holding wind, gap, humidity and overnight cloud. Rejected:
   - humidity is the gap measured again (why it was removed from the inversion score);
   - mist already has a clear-night term on total cloud; a shared low+mid term would count clear sky twice
     for mist or replace its term, and either moves the 17 Oct score;
   - the two subjects want different things from cloud and wind.

   A pure helper that only reads (e.g. "mean cloud over these slots") may be shared; weights and ramps stay
   in each calculator.
4. **Fog depth must never reach mist.** A deep, well-capped layer is good for an inversion and bad for the
   riverside shot. No inversion-strength input may feed the mist score.
5. **Inversion may read mist's carriers, never the reverse, and every such read is named.** If Phase 2
   reads `MistTrend` (it carries the night-side slots), that is a dependency on a mist carrier: a test in
   the inversion suite names it, and **`MistSlot` is not changed for inversion's sake** (no new fields on
   it; inversion gets its own night carrier if it needs low/mid cloud).
6. **Open-Meteo load is a shared risk.** Production is on the free tier, weighted by variable count, and
   has had 429 storms (`application-prod.yml` ~75). A failed fetch leaves mist unscored too. Every
   variable added is counted against that (§4 Phase 1b). **Running total (2026-10-30):** the valley
   profile request is separate from the main fetch, so its failure never leaves mist unscored. It
   carries 15 variables after 1b, 17 after Phase 2 and 22 after Phase 3. That is a weight per point of
   1.5 → 1.7 → 2.2, about 45 → 51 → 66 call-equivalents per run at ~30 sites: about +14 % → +16 % →
   +21 % on the main fetch's call-equivalents. `past_days=1` adds nothing below 14 days.

---

## 4. Phases

One PR per phase, each branched from `main` after the previous merged (CLAUDE.md *How every code change
is made*). Every phase: Sonnet builds in its own worktree; the backend build ladder through `clean verify`
with the integration exclusion; a `changelog.d/` entry; `docs/engineering/reference/conditions.md`
updated where behaviour changes. No phase spends Anthropic money.

### Phase 0: mist guards (tests only)

- Copy the owner's file into `backend/src/test/resources/valley-mist/open-meteo-brathay-2026-10-16_20.json`
  unchanged, with a sibling `README.md`: source, coordinates, returned elevation 68 m, units (wind in
  **mph**), the timezone note (the file says `Europe/London` with offset 0 though 17 Oct is BST; daily
  maxima at 13–14h confirm the times are UTC), and that it lacks visibility, precipitation, weather code,
  radiation, boundary layer, total cloud and air quality.
- **Build the fixture through the production parser, not a hand mapper.** `extractAtmosphericData`
  requires the missing fields (`requireDouble`/`requireInt`), `extractMistTrend` returns null without
  visibility, and the air-quality hourly must be non-null. So: deserialise the file into
  `OpenMeteoForecastResponse` (it ignores unknown fields), patch the hourly arrays with its setters, then
  call the real `extractAtmosphericData` so `findBestIndex` and `extractMistTrend` are exercised:
  - visibility 20,000 every hour (never 0: `visibilityMetres` is a primitive int and 0 reads FOGBOUND);
  - precipitation 0.0; `cloud_cover` = max of the three layers (exact here: mid and high are 0 overnight);
  - wind × 0.44704 (mph → m/s); dummy weather code, shortwave radiation and boundary layer;
  - an air-quality response with an empty hourly.
  Each patch is commented in the test.
- **Real-data test**: event 17 Oct 06:41 UTC SUNRISE, so the parser picks 07:00 itself. Assert band
  **LIKELY**, score **7.03 ± 0.01**, sub-scores pinned in a comment, and the tie noted (§1.3). A second
  case at a sunrise that resolves to 06:00 asserts POSSIBLE (5.03).
- **Fix `ValleyMistCalculatorTest.brathay()`**: keep it (it pins the invented-cooling case) and correct its
  comment's event hour and provenance. No other M0 fixture or assertion changes.
- **Isolation test** (`ValleyMistIsolationTest`): run the real chain, `augmentWithInversionScore` then
  `augmentWithValleyMist`, on the real fixture, varying only inputs mist must not read: 925/850
  temperatures, boundary layer, elevation, `overlooks_water`; later phases add their new inputs here.
  Assert the mist score and band are identical.
- **Prompt isolation test**: for a site that is both `mist_prone` and inversion-eligible, the
  `VALLEY MIST CONDITIONS` block text is identical whatever the inversion inputs. (It cannot test what
  Claude does with the neighbouring block; see the production query below.)
- **Inversion baseline**: the same file scores inversion **== 6.0** at 07:00 for a 335 m
  `overlooks_water` site (every level colder than the surface). Phase 1 should leave this at 6.0.
- **Production query (owner, read-only)**: which sites are `mist_prone` AND `elevation_m ≥ 200` AND
  `overlooks_water`? Those are the only sites where an inversion change can reach mist through Claude.
  Record the answer in §8.

### Phase 1a: measure first (no code)

For every eligible site, at the coordinates production actually sends (the location's `lat`/`lon`), and
for a valley-floor point below each (picked by hand):

- Open-Meteo's returned `elevation`, and the hourly `temperature_2m`, `temperature_975hPa`/`950hPa`/
  `925hPa`/`850hPa`, `geopotential_height_975hPa`/`950hPa`/`925hPa`/`850hPa`, low cloud and 10 m wind,
  for the dated candidates in §8, using the historical-forecast API exactly as the Brathay file was made.
- Confirm from the Open-Meteo docs how `temperature_2m` is downscaled (`elevation`, `cell_selection`).
- Check whether the models `best_match` hands over to at longer lead times provide 975/950 hPa at all.
- Check whether the archive API (`archive-api.open-meteo.com`, already used by `OpenMeteoArchiveClient`)
  serves ERA5 pressure-level temperatures; that decides whether the automatic check below is possible.

- **The `elevation=` request parameter.** For two or three sites, fetch the same point with and without
  `elevation=<valley floor>` and record how `temperature_2m` changes. This tells us whether the parameter
  gives a usable valley-floor surface temperature from the same coordinates (owner idea, 2026-10-29).
- **The automatic valley-floor estimate** (Phase 1-pre below): for each eligible site, the lowest of a grid
  of Open-Meteo elevation points within about 2 km, checked by eye against the map. Wrong answers to look
  for: a neighbouring valley, a lake surface, a site on a broad plateau with no valley below.
- **Why the returned elevation moved.** Stainton came back as 235 m in one fetch and 214 m in the next for
  the same coordinates (§8). Find out why before any design depends on that field.

This container cannot reach Open-Meteo or most of the web (proxy), so the owner runs these requests or a
session with network access does. Results go in §8. **The answer to "is the surface the fell?" decides the
shape of 1b**, so 1b is not designed in detail until 1a is in.

### Phase 1-pre: location heights (owner idea, 2026-10-29; its own PR, before 1b)

Three heights, kept apart:

1. **The viewpoint's height is already a static, automatic property.** `locations.elevation_m` is filled on
   add by `LocationEnrichmentService.fetchElevation` (Open-Meteo's elevation API, a 90 m Copernicus DEM)
   and shown in the add dialog; the inversion score reads this stored value, not the forecast response's.
   The gaps:
   - it is fetched only at add time, and **cannot be edited afterwards** (`UpdateLocationRequest` has no
     elevation field; the inline editor has no box);
   - **older locations are often null** (valley-mist M0 found 18 of 125 candidates with a value);
   - a 90 m DEM cell averages a summit with its slopes and can read tens of metres low.

   **OS maps were considered and rejected for now.** OS Terrain 50 is free (OGL) but a bulk download,
   not a lookup API; the OS Data Hub APIs need an account key. The accuracy is not needed: pressure levels
   are about 220 m apart, so ±20–30 m does not change a result. Fixes:
   - a one-off backfill of null `elevation_m` from the same API;
   - an editable elevation field in the location editor, so a summit can be corrected by hand from the OS
     map, as the V86 values were.
2. **The height the forecast's 2 m temperature refers to is set, not stored.** Open-Meteo chooses it
   unless told, hence 235 m vs 214 m. Pass `elevation=` on the request so the surface-versus-aloft
   comparison is deterministic (which height to pass is decided by 3 and by 1a).
3. **The valley-floor height is a new static property, auto-suggested.** It is what the inversion
   comparison needs: fog forms in the valley below the viewpoint. Open-Meteo's elevation API takes up to
   100 coordinates per call, so on add or edit one call can sample a grid within about 2 km and suggest
   the lowest point; the editor shows "Valley floor ≈ 120 m (suggested)" and the admin confirms or
   corrects it. A nullable column, written by the editor only, never inferred silently at forecast time.

**Build spec, revised after three reviews (2026-10-30: backend and data, frontend and roles, scope).**
One PR, admin-only UI. Nothing in the forecast path reads the new columns until 1b.

⚠️ **What it does change live, said plainly:** an admin editing a site's `elevation_m` moves everything that
reads that column, today: inversion eligibility (`ForecastDataAugmentor`, 200 m with `overlooks_water`),
the "Snow on the fells" topic (`SnowTopsHotTopicStrategy`, null suppresses it) and the neighbour guard
(`NeighbourOutlierGuard`, ±150 m pools). That is the point of making it editable, and it happens one
deliberate edit at a time. The editor warns when an edit crosses 200 m on an `overlooks_water` site
(Ashness Bridge and Fewston Reservoir sit at exactly 200 m).

**Dropped from this PR after review:**
- *The nightly elevation backfill.* Filling about 100 null heights would silently start the snow-tops topic
  at valley sites and reshuffle the neighbour guard in every region, and nothing in 1b needs it (every
  inversion-eligible site already has a height). If wanted later it is its own PR, with a column-scoped
  `updateElevationIfNull` (`… WHERE elevation_m IS NULL`), a `servedEpoch.bump()`, its own pass in
  `GridCellBackfillJob` with its own cap and failure counter, all locations (the job's documented scope),
  a skip-and-log for any `overlooks_water` site the fill would make eligible, and the snow-tops and
  neighbour-guard shifts written down first.
- *The Add dialog changes.* Inversion sites are rare (the last three went in by SQL); the editor's Suggest
  covers them. `AddLocationRequest` and the Add dialog are untouched.

**1. Migration `V201__location_valley_floor.sql`:** `locations.valley_floor_m INTEGER NULL`,
`valley_floor_lat DOUBLE PRECISION NULL`, `valley_floor_lng DOUBLE PRECISION NULL`. Plain columns written
only by the admin's `LocationService.update` (no scheduled writer, so no column-scoped updater; a sentence
in the entity Javadoc says so, as `mist_prone`'s does). Testcontainers migration test in the
`ValleyMistReadingMigrationTest` style (CI only).

**2. Entity, DTO, request.** `LocationEntity` gains the three fields; `LocationDto` and `LocationDtoMapper`
gain `valleyFloorMetres`, `valleyFloorLat`, `valleyFloorLng` (role-free terrain facts; harmless on the public
ETag-cached `GET /api/locations`). `UpdateLocationRequest` gains, appended last: `Integer elevationMetres`,
`Integer valleyFloorMetres`, `Double valleyFloorLat`, `Double valleyFloorLng`, `Boolean clearValleyFloor`
(all null = "don't change"; `Boolean`, not `boolean`). Keep every existing constructor compiling with
explicit overloads (tests call the 7-, 8- and 9-arg forms dozens of times).

**3. Update rules (`LocationService.update`)**, each failure an `IllegalArgumentException` (mapped to 400 by
`GlobalExceptionHandler`):
- `elevationMetres` non-null: integer −50..1,500 m, then set. There is no way to clear an elevation through
  this API, by design.
- Valley floor: all three non-null sets them; one or two present is a 400; `clearValleyFloor = true` with
  any of the three is a 400; `clearValleyFloor = true` alone nulls all three.
- When a floor is being SET (it differs from what is stored), validate the height −50..1,500 m, the
  coordinates in range, and that the floor is within 10 km of the location's coordinates **as this same
  request leaves them** (the `subRegionId` precedent). 10 km, not 5: Keswick is about 6.8 km from
  Blencathra and was §8's working reference.
- A coordinate change touches neither height (today it re-fetches only the grid cell; keep that).

**4. Valley-floor candidates (`LocationEnrichmentService.valleyFloorCandidates(lat, lon)`)** and
`GET /api/locations/valley-floor-candidates?lat=&lon=` (ADMIN, same `@PreAuthorize` as `/enrich`;
synchronous). One call to Open-Meteo's elevation API with **96 points: 8 compass sectors × 12 points**
(rings at 1, 2, 3, 4 and 5 km, spread across each sector's 45°, built with `GeoUtils.offsetPoint` so
longitude scales with latitude; coordinates formatted with `String.format(Locale.ROOT, "%.5f", …)`).
Also sample the location point itself (97 ≤ 100). For each sector, the lowest point; keep it only if it is
at least 30 m below the sampled location height (Javadoc: the comparison is against the DEM sample, not the
stored OS height). Return **always** `{ "siteSampleMetres": n, "candidates": [ … ] }`, candidates sorted by
height, each `{metres, lat, lng, distanceKm, bearing}` (`bearing` a compass point such as `"NE"`; distance
from a new `GeoUtils.distanceKm` or a named conversion, not a magic number). An empty list when none
qualify; on any failure (catch `Exception`, a list whose size is not 97, or nulls) a 502 with a message,
so the client can tell "none" from "failed". Each call counts as about 97 locations in Open-Meteo's quota:
negligible, noted under rule 6.

**5. The model cell, shown not stored.** `GET /api/locations/valley-floor-cell?lat=&lon=&elevation=`
(ADMIN) makes a minimal forecast request (reuse `fetchGridCell`'s shape; `OpenMeteoForecastApi` gains an
`elevation` parameter) and returns `{cellLat, cellLng, cellElevationMetres}`. The editor shows it for the
chosen floor ("model cell 54.575, −3.152, 80 m, 0.4 km from the floor") so a wrong valley is visible before
1b. 1b will request the floor's own lat/lng with `elevation=valley_floor_m`, which pins both.

**6. Editor UI (`LocationManagementView.jsx`, inline editor's second row, the Lat/Lon row, made
`flex-wrap`).**
- *Elevation (m)*: `<label htmlFor>`, `type="number" step="1" inputMode="numeric"`, `inlineInputClass`.
  Parsing: `''` → null, else `Math.round(Number(v))`; client-side −50..1,500 check. Emptying a stored
  value blocks Save with `editError` ("Elevation can't be cleared; enter a value"). Warn inline when the
  new value crosses 200 m on an `overlooks_water` site.
- *Valley floor*: shows the stored floor (height and coordinates) or "—". **Suggest** (a `<button
  type="button">`, disabled while the edited lat/lon are invalid) calls the candidates endpoint with the
  EDITED coordinates and lists the candidates (height, distance, bearing); picking one fills height and
  coordinates and fetches its model cell (point 5). The height field is editable only once a floor exists
  (stored or picked); editing it keeps that floor's coordinates. **Clear** (`<button type="button">`)
  blanks the three and sets `clearValleyFloor` only if a floor was stored; a later pick resets it. Status
  text: "No valley floor 30 m below within 5 km" for an empty list, an error message on failure; neither
  touches the current values. A pick overwrites a hand-typed height (it is an explicit action).
- *Stale replies:* every async reply checks it still belongs to the open editor (`editValues.locId`, a
  request token) and is dropped after Cancel or a row switch; Save is disabled while a request is in
  flight.
- *Payload:* keep a baseline at `handleStartEdit` and send `elevationMetres` and the floor (all three, or
  `clearValleyFloor`) **only when they differ from it**, the `subRegionChange`/aliases pattern. An unchanged
  save sends exactly today's payload (the existing exact-payload test at `LocationManagementView.test.jsx`
  ~:350 must pass untouched).
- *Coordinate hint:* when `parseFloat(editValues.lat/lon)` differ from the stored numbers, a one-line hint
  "Coordinates changed: check elevation and valley floor" (`inline-edit-coords-hint`); it disappears when
  they are put back.
- `data-testid`s: `inline-edit-elevation`, `inline-edit-elevation-warning`, `inline-edit-valley-floor`,
  `inline-edit-valley-floor-suggest`, `inline-edit-valley-floor-candidate-{i}`,
  `inline-edit-valley-floor-cell`, `inline-edit-valley-floor-clear`, `inline-edit-valley-floor-status`,
  `inline-edit-coords-hint`. Tailwind only; the new `forecastApi.js` functions get JSDoc like
  `enrichLocation` and are added to the test's `vi.mock` factory. No phone-only behaviour; location
  management is admin and desktop-first, and the wrapped row must not overflow at phone width.

**7. Docs in the same PR:** `reference/api-endpoints.md` (both new endpoints, ADMIN; the new PUT fields),
`reference/conditions.md` (beside `mist_prone`: the valley floor, and that 1b will read it),
`reference/database-migrations.md` (V201), this plan's status, a `changelog.d/` entry.

**8. Tests.** Backend: candidates (97 points requested, coordinates formatted with `Locale.ROOT`, lowest per
sector, the 30 m margin, sorted, empty list, failure → 502) with the HTTP call stubbed (the existing
`RETURNS_DEEP_STUBS` tests stub exact URIs, so stub the new call explicitly); the cell endpoint; every
update rule in 3, including the partial-floor and clear-plus-values 400s, the 10 km check against the
request's own coordinates, and that a coordinate change leaves both heights alone; controller 403 for
PRO/LITE on both endpoints; DTO mapping. Frontend (Vitest): an unchanged save sends no new keys; elevation
edit sends a number; empty blocks Save; the 200 m warning; Suggest lists candidates, a pick fills and
fetches the cell; "none" and error messages; a reply after Cancel is ignored; Clear with and without a
stored floor; the coordinate hint appears and disappears. The 80% per-class coverage gate applies.

Out of scope: anything that reads the valley floor (1b), the elevation backfill (above), the Add dialog,
and changing which sites are inversion-eligible (beyond an admin's deliberate elevation edit).

### Phase 1b: the warm layer at the right height (live; was "in shadow mode")

Sketch; finalise after 1a.

- **The surface reference.** If 1a confirms the 2 m surface is the fell, the reversal must be measured from
  a valley-floor temperature. Options, for the owner (§7): a valley-floor point per site (new location
  columns, set by hand like `mist_prone`; one more forecast sample per site, so more Open-Meteo load), or
  the same point re-requested with Open-Meteo's `elevation=` set to the valley floor (also an extra
  request). There is no zero-cost option; the extra requests count against rule 6.
- **New variables**, nullable everywhere (`getDoubleValue`, never `require*`, or a model without 975/950
  fails the whole fetch and mist goes unscored): `temperature_975hPa`, `temperature_950hPa`,
  `geopotential_height_975hPa`/`950hPa`/`925hPa`/`850hPa` (heights, not standard-atmosphere guesses: under
  1025–1030 hPa, 975 hPa sits near 420–460 m, not 320 m). Consider whether they belong in
  `FORECAST_PARAMS` (which also serves `fetchForecastBriefing` and the astro batch) or in a second constant
  for inversion-eligible sites only. Count the added load (24 → 30 variables if all are added to the one
  constant) and decide against the 429 history.
- **Plumbing.** Parse the response's top-level `elevation`, and carry it to the calculator and to
  `PromptBuilder`. Append the new `WeatherData` fields **after** `precedingPrecipitationMm` (it is
  positional with several adjacent `Double`s, and `precedingPrecipitationMm` is mist's wet-ground input:
  a swap would compile and silently move mist). Change `reversalCelsius`'s signature with its one caller.
- **Profile walk.** From the reference surface upward over 975 → 950 → 925 → 850: skip any level whose
  geopotential height is not at least a minimum clearance (proposed 50 m) above the reference elevation;
  *reversal* = the warmest level of the **first** rise above the surface (the first local maximum walking
  up, so a separate warm layer aloft cannot mask a surface inversion); *warm-layer top* = that level's
  geopotential height. Fall back to 925-only behaviour when the new levels are null, and document that
  this happens at longer lead times.
- **Clearance.** Fog tops out in the lower part of the warm layer, so requiring the viewpoint to be above
  the warm-layer top is stricter than the physics. Proposed: viewpoint above the first warm level's height
  clears; within one level spacing below it caps at MARGINAL; further below caps at VETOED. Thresholds are
  priors; the review of 1b decides them with 1a's numbers in hand. The boundary-layer check is dropped
  where a profile exists (with no reversal the lapse gate already caps at 6, so the fallback adds nothing).
- **~~Shadow mode~~ Superseded 2026-10-30: live, with the old score logged alongside and a revert switch** (see Status). Original text: the new score is computed and logged (`[INVERSION v2] site date event old=… new=…
  reversal=… top=… ref=…`), and optionally stored in a new nullable `slot_atmosphere` column; **the
  existing score keeps driving the hot topic, Coming up, `INVERSION_CALC` and the prompt.** Switching over
  is its own small PR after a winter of comparisons (§6), and it records the switch date in
  `conditions.md` so the `INVERSION_CALC` series never mixes the two regimes silently.
- **Prompt.** On merge (no shadow period, 2026-10-30) the user-message reversal line states the
  level and the top; the system prompt's "~760m" wording changes only with the owner's sign-off (shared
  batch cache prefix, near the prompt-regression suite). `PromptGoldenMasterTest` (darksky-inversion
  fixture) and `PromptBuilderTest` (~1480–1509) string checks will need regenerating then; they are not
  prompt-regression assertions.
- Tests: the walk (levels below the minimum clearance skipped, first local maximum chosen over a warmer
  layer aloft, nulls fall back to 925), clearance boundaries, the Brathay baseline still 6.0, the isolation
  test extended with every new input.

### Phase 1b build spec (2026-10-30; supersedes the 1b sketch above where they differ)

Branches from `main` after Phase 1-pre merges (it reads 1-pre's valley-floor columns). Live on merge, with
the old score logged beside it and a revert switch (Status). Mist is untouched: nothing here reads or
writes a mist input, and `FORECAST_PARAMS` does not change.

**1. A separate valley profile request, inversion sites only.** For each enabled inversion-eligible
location (elevation ≥ 200 m and `overlooks_water`) that has a confirmed valley floor, fetch ONE extra
forecast at the stored valley-floor lat/lng WITH Open-Meteo's `elevation=<valley_floor_m>` (pinning both;
§8: `elevation=` picks a cell of that height, and the floor's own coordinates keep it in the right valley;
the 1-pre editor shows the admin which cell that is), hourly:
`temperature_2m, dew_point_2m, cloud_cover_low, visibility, wind_speed_10m,
temperature_{975,950,925,900,850}hPa, geopotential_height_{975,950,925,900,850}hPa`
(15 variables, a new constant `INVERSION_PROFILE_PARAMS`). Batched like the existing multi-coordinate
fetch (one HTTP call per chunk; about 29 sites today, so one or two calls per run), resilient, and nullable
everywhere (`getDoubleValue`): a missing level or a failed fetch means "no profile", never a failed slot.
The batch path fetches it once per run beside `BatchWeatherPrefetcher`; the single-location path fetches it
on demand. `OpenMeteoForecastApi` gains a method that takes `elevation` (the existing one does not).
A location with no valley floor gets no profile and keeps today's calculator (point 5).

**2. `InversionProfile` carrier.** Per location: the returned cell (lat, lng, elevation) and, per hour, the
valley readings and the five levels (temperature and height). Carried on `AtmosphericData` as a new
nullable field appended last. The Phase 0 isolation test gains it as an inversion-only input.

**3. `InversionScoreCalculatorV2` (new, pure; the old class stays untouched for the side-by-side log and the
revert switch).**
- *Reference:* the valley cell's 2 m temperature at its returned elevation `h0`.
- *Levels:* only those whose geopotential height is at least 50 m above `h0` (the summit trap, §8).
- *Warm layer, per hour:* walk (h0, T0) then the valid levels upward. **Base** = the last point before the
  first rise (temperature higher than the point below it); **top** = the first local maximum after the
  base; **strength** = T(top) − T(base). No rise = no warm layer. A rise straight from the surface is a
  *surface-based* layer (base = h0).
- *Hours examined:* the event slot and the night side (sunrise: T−4h..T; sunset: T−2h..T). Use the hour
  with the strongest layer (§8, Penrith: the layer that made the fog was gone by the event slot).
- *Regime and clearance* (viewpoint height `E` = the location's stored elevation):
  - **Elevated layer** (base ≥ h0 + 150 m; a stratus or deep fog sea): the cloud top sits within the
    layer's lower part (§8). `E` below base → **inside, cap 6.0**. `E` between base and the next level
    above it → **edge, cap 8.0**. `E` at or above that next level → **clear**.
  - **Surface-based layer** (a shallow radiation-fog sea, top below the first level): needs valley fog
    evidence (night-side valley visibility < 5 km, or valley gap ≤ 1 °C with valley wind ≤ 2 m/s). With it,
    a viewpoint at least 100 m above `h0` is **edge, cap 8.0** (depth unknown); without it, **cap 6.0**.
  - **Viewpoint in cloud:** the viewpoint's own cell at the event slot with low cloud ≥ 80% AND
    visibility < 5 km → **cap 6.0** (§8, 4 Nov Skiddaw; 15 Oct Scafell at 16:00 had 89% but 12.7 km, so
    passes).
- *Surface terms* (from the valley cell at the event slot): moisture `MoistureScoring.gapScore` (called, not
  changed; rule 2), wind 0–3 (today's steps), and **sea evidence 0–2** replacing the 15–80% low-cloud gate:
  2 when valley low cloud ≥ 50% at the event or night-side valley visibility < 1 km; 1 when night-side
  valley visibility < 5 km; else 0.
- *Strength:* ≥ 2.0 °C allows 10; a weaker layer caps at 8.0; no layer caps at 6.0.
- Score = min(moisture + wind + sea, every cap that applies). Named constants for every threshold; they are
  priors from four mornings.

**4. Expected results on the four mornings** (hand-derived; the builder pins what the code computes and
reports any difference rather than tuning):

| Morning | Viewpoint | Expected |
|---|---|---|
| 15 Oct 2025 07:00, valley Scales | Blencathra 868 m | base ≈ 683 m, next level 903 m: edge, cap 8; ≈ 7, MODERATE |
| 15 Oct 2025 16:00, valley Wasdale | Scafell Pike 978 m | base ≈ 675 m, next 894 m: clear; strength ≈ 4.7 °C; ≈ 7 |
| 15 Oct 2025 07:00, valley Keswick | a 451 m site | inside: 6.0 (today's calculator: 7, the false positive) |
| 4 Nov 2024 08:00, valley Keswick | Skiddaw-like 911 m (cell in cloud) | in cloud: 6.0 |
| 4 Nov 2024 08:00, valley Keswick | Latrigg 368 m | inside: 6.0 |
| 15 Jan 2025 09:00, valley Glenridding | Helvellyn 950 m | base ≈ 469–682 m: clear; ≈ 6–7 |

**5a. Safety without a shadow period (2026-10-30, from the 1-pre scope review).**
- *Per-site rollout and revert:* V2 runs only where `valley_floor_m` is set; a site without a confirmed
  floor keeps today's calculator, and clearing a floor in the editor puts that one site back.
- *The old score is persisted, not just logged:* a nullable `slot_atmosphere.inversion_score_v1` (V202 or
  the next free number), written beside `inversion_score` on every slot V2 scored. Logs rotate; the
  `INVERSION_CALC` series must not mix the two without a record.
- *First-winter asymmetry:* V2 may lower a score freely, but may raise it to at most the old score + 1, and
  never to STRONG (9+) where the old score was below MODERATE (7). False positives cost a prompt block and a
  rating boost (the 15 Oct Cat Bells case); V2 is expected mostly to lower scores, so the cap costs little.
  A named constant and a config flag (`photocast.inversion.v2.raise-cap-enabled`, default true) so the owner
  can lift it after a winter.
- *The switch is a restart, not a deploy:* `photocast.inversion.v2.enabled` is a configuration property, so
  flipping it needs the backend restarted (an env var on the production host), which also clears the
  briefing and hot-topic memos.

**5. Wiring and the switch.** `ForecastDataAugmentor.augmentWithInversionScore` computes BOTH scores when a
profile exists; `photocast.inversion.v2.enabled` (new `@ConfigurationProperties("photocast.inversion")`,
default true, documented in `application-example.yml` and `reference/configuration.md`) decides which one is
stored on the slot and drives the readers. Without a profile, the old score as today. One INFO line per
scored slot: `[INVERSION v2] <site> <date> <event> old=<n> new=<n> regime=<…> base=<m> top=<m>
strength=<°C> viewpoint=<m> valley=<m> caps=<…>`. The readers (hot topic, Coming up, `INVERSION_CALC`)
need no change; `reference/conditions.md` records the switch date so the `INVERSION_CALC` series is
read in two halves.

**6. Prompt (user message only).** When v2 scored the slot, the "Measured reversal" line states the warm
layer instead of the 925 hPa difference: `Measured reversal: +Z °C, warm layer from about X m to Y m above a
valley at h0 m; this viewpoint (E m) is clear of / at the edge of / inside it.` The system prompt is not
touched (shared cache prefix; its "~760m" wording is now slightly stale and is flagged for the owner).
`PromptGoldenMasterTest`/`PromptBuilderTest` string checks are regenerated; prompt-regression assertions
are not touched.

**7. Tests.** The four fixtures (`docs/engineering/inversion-v2-data/2a, 2b2, 2c`) copied to test resources
and run through the parser and V2 (table above); walk unit tests (levels below h0+50 skipped, surface-based
vs elevated, top = first local max, no rise); each cap; the switch both ways; the batch fetch (chunking,
failure → no profile); the Phase 0 mist guards unchanged and the isolation test extended with the profile.

**8. Operational.** The owner sets valley floors through the 1-pre editor (Suggest, check the model cell,
save) **before this merges**, at least for Cat Bells, Latrigg, Blencathra, Helvellyn, Scafell Pike and the
five sites that are both mist-prone and inversion-eligible; otherwise 1b changes nothing where it matters.
Sites without one keep today's score.

### Phase 1b spec revisions after two reviews (2026-10-30; these override the spec above)

From a physics review that re-ran the algorithm on the four mornings, and a code-integration review.

**Algorithm (physics review).**
- *Strength* is rounded to 0.1 °C. *Tie-break* between hours: the hour nearest the event slot wins. The
  window is anchored to the event SLOT, not the sunrise instant.
- *Surface-based* means the layer's top is the FIRST valid level (a shallow layer). A rise from the surface
  that keeps going (03:00 at Scales on 15 Oct, warming to 1,135 m) is treated as *elevated*, with base = the
  coldest point below the top. This puts Blencathra's 15 Oct row at **edge, 7** as observed.
- *A non-surface base below h0 + 150 m* (reachable for floors above about 300 m, e.g. Malham Tarn): treat as
  elevated. *Surface-based with fog evidence but E < h0 + 100 m*: cap 6. *Equal adjacent temperatures* are
  not a rise.
- *Missing levels:* skip null levels; keep the profile when at least one valid level exists (2c has no
  900 hPa and must still score: Skiddaw 6, Latrigg 6).
- *Windows:* sunrise night side T−4h..T; **sunset uses T..T+2h** (as mist does; T−2h..T is afternoon).
  Fog evidence uses the same window; "gap ≤ 1 °C with wind ≤ 2 m/s" must hold in the SAME hour.
- *Surface terms come from the event slot*, whichever hour supplied the strongest layer.
- *Design consequence, stated:* elevated "clear" needs E at or above the level above the base (lowest
  about 640–690 m), so **no roster site below 600 m can exceed 8 under V2**; the "Valley inversions" topic
  and STRONG come only from summits. Intended (low sites cannot see deep seas), and it must be written into
  `conditions.md`.
- *Fixtures pin the historical cells.* Production fetches with `elevation=`, a different cell with slightly
  different temperatures; the tests say so. The expected table shows V2 raw AND stored (after any cap).
- Known fragile thresholds (visibility 4,960 vs 5,000 m at Thirlmere; Cat Bells 451 m against the 975 hPa
  height of 432–471 m; Blencathra against 925 hPa at 861–910 m) are listed in the calculator's Javadoc.

**Raise cap: DECIDED 2026-10-30 (owner): option A, the cap applies only where E < 600 m; summits score uncapped.** The low-site cap keeps the 15 Oct Cat Bells-type false alarm small while V2 is new; summits are exempt because today's score reads their own clear cell and would hold confirmed inversions down. `photocast.inversion.v2.raise-cap-enabled` (default true) and a named `RAISE_CAP_MAX_ELEVATION_M = 600` constant; lift after a winter of `inversion_score_v1` / `inversion_score_v2_raw` evidence. Original analysis: As specified, it blocks the true positives: the old score reads a
summit's own clear cell, which the low-cloud gate caps at 5–6, so Helvellyn on 15 Jan (confirmed) would be
stored 6, NONE. Recommendation: apply the cap only where E < 600 m (where the false positives were),
summits uncapped. Alternative: no cap, relying on per-site revert.

**Build-review amendments (2026-10-30, planner; these override the walk above).** A physics review of
the built code found that the "first rise" rule lets a shallow surface blip hide the real layer (2b2,
Scales 04:00: a 0.6 °C rise to 471 m masked 4.4 °C from 685 to 1,134 m), and can rate a viewpoint clear
when it is inside a higher-based layer.
- *Strongest segment:* each hour takes every maximal strictly rising run along the floor point and the
  valid levels; a run whose rounded strength is below `MIN_LAYER_STRENGTH_C` = 0.3 °C is noise (no
  0.0 °C "layers"); the hour's layer is the strongest remaining run, a tie keeping the lower one.
- *Base of a run from the floor:* surface-based only when its top is the first valid level; a run from
  the floor that goes on past the first level is elevated with base = the first valid level. Known
  discontinuity, deliberately conservative: a viewpoint between h0 + 100 m and the first level can flip
  edge ↔ inside on a small 950 hPa change.
- *Switch off* skips V2 and its profile fetch entirely (a true revert; no old-vs-new comparison while off).
- *Era marker:* `inversion_score_v2_raw IS NOT NULL` is the exact per-row marker; `inversion_score_v1` is
  null in the rare case where the old calculator could not score.
- None of the six fixture rows changed.

**Code integration (integration review).**
1. *Plumbing.* `fetchWeatherAndTriage` gains an overload carrying `Map<Long, InversionProfile>` keyed by
   LOCATION ID (not coordKey). `null` = fetch on demand (the six-argument callers: JFDI, force-submit,
   retry); a map without the key = no profile, never an on-demand fallback. Both collector paths
   (`collectScheduledBatches`, `collectRegionFilteredBatches`) prefetch, AFTER the weather and cloud
   prefetches. One static eligibility predicate (elevation ≥ 200, `overlooks_water`, floor set) shared by
   prefetch and on-demand.
2. *Resilience.* The profile fetch copies `fetchPressureLevelCloudBatch`: shared rate limiter only, NO retry
   and NO `open-meteo` circuit breaker, stop on the first failed chunk, a time budget. A new chunk helper
   sends a comma-separated `elevation` list (the 1-pre `getForecastAtElevation` is single-point). A contract
   test shows Open-Meteo accepts a multi-value `elevation`. On demand, the fetch is in its own try/catch,
   outside the weather try block: a profile failure never fails a slot or unscored mist.
3. *On-demand memo.* JFDI calls per location × 4 dates × 2 events; memoise per `(floorLat, floorLng, floorM)`
   for the invocation (or a short TTL) so a site costs one request.
4. *Carrier.* One appended nullable `InversionV2Result` on `AtmosphericData` (v1 score, V2 raw, stored,
   regime, base, top, strength, h0, E, clearance, drove) plus the profile sliced to the event and night-side
   hours. Every `withX` copy carries it, with a "leaves every other field alone" test per `withX`. Keep a
   delegating constructor at today's arity so existing tests compile unchanged.
5. *Augmentor.* Keep the 8-argument `ForecastDataAugmentor` constructor (defaults: V2 on) and the 3-argument
   `augmentWithInversionScore`; read the profile from `AtmosphericData`. The Phase 0 guards then only gain
   variants (profile layers, null, failed) and still assert mist identical.
6. *Nulls.* Old score null but V2 scores: store V2 capped at 6. V2 null with a profile (hours missing):
   fall back to old.
7. *Storage.* Migration V202 (read the number at build time): `slot_atmosphere.inversion_score_v1` AND
   `inversion_score_v2_raw`, nullable, written on EVERY write (null when V2 did not compute), so a cleared
   floor leaves no stale value. `inversion_score_v1 IS NOT NULL` is the per-row "V2 era" marker; the
   `INVERSION_CALC` split is per site, not one date; say so in `conditions.md`. Testcontainers migration test.
8. *Whole numbers.* V2 terms and caps are whole; caps as `Math.min(score, 8.0)`; a test pins V2 whole-valued
   so the prompt's rounding and the readers' raw `≥ 9` cannot disagree.
9. *Prompt.* User message only. A standalone line when V2 drove the score, e.g. `Warm layer: +Z °C from about
   X m to Y m above a valley at h0 m; this viewpoint (E m) is clear of it / at its edge.` (inside caps at 6,
   so it never reaches the prompt block). Keep the "Measured reversal" line exactly as today on the fallback
   path. **Golden masters and `PromptBuilderTest` are NOT regenerated**: the fallback must stay byte-identical,
   and new tests cover the V2 line. The system prompt is untouched.
10. *Placement.* `InversionScoreCalculatorV2` lives in `com.gregochr.goldenhour.service` (MoistureScoring is
    package-private). h0 = `valley_floor_m` (with `elevation=` Open-Meteo echoes it).
11. *Config.* `photocast.inversion.v2.enabled` / `.raise-cap-enabled` in a `SubRegionProperties`-style class;
    env-var plus restart reverts; documented in `application-example.yml` and `configuration.md`.
12. *Load.* About +14% on the main fetch's call-equivalents; noted under rule 6.
13. *Docs:* `conditions.md`, `configuration.md`, `database-migrations.md` (V202), `pipeline.md` (the extra
    prefetch, and that its failure never fails a slot).

### Phase 2: the clear night (inversion only, live)

- An inversion-only night term, on its **own** carrier extracted from the same hourly arrays (no new
  request; `MistSlot` untouched, rule 5). Window: decide in review between the existing T−3h and roughly
  21:00–05:00 local; define SUNSET explicitly (proposal: the inversion is a dawn subject; score the
  coming night only for a sunrise, and leave SUNSET as today).
- Cloud measure: **mid + high** over the window, or low cloud excluding the last two hours before the
  event. Low cloud forming in the valley before dawn is the fog itself (18 Oct 06:00 had 54%) and must not
  count against the night.
- **Scoring shape.** A ramp makes scores fractional for the first time. Before building, pick one rule for
  the band boundary (round everywhere, or compare raw everywhere) so the prompt's rounded "9/10 STRONG"
  and the raw-score hot topic cannot disagree. An additive term under a cap of 10 lifts NONE and MODERATE
  mornings and brings back the "calm saturated dawn reads STRONG" problem the class comment describes; so
  the proposal is a **damping multiplier or a cap** (an overcast night caps the score), not an added point.
- **Option B (owner decision, §7):** let a clear, calm, moist night (inversion's own reading of it, not the
  mist band) stand in for the low-cloud deck when `cloud_cover_low` is under 15% at the event.
- Tests: clear vs overcast nights, ramp ends, the cap, the gate bypass, the rounding rule, unchanged scores
  for existing `InversionScoreCalculatorTest` cases with no night data.

### Phase 3: wind at summit height (inversion only, live)

- `wind_speed` at the levels from Phase 1 (consider 900 hPa, which fills the 925–850 gap), nullable. Pick
  the level whose geopotential height is nearest the viewpoint; for 200–600 m sites usually 975 or 950.
- A ramp that **caps** the score (wind across the cap churns the top of the sea): proposed no cap at
  ≤ 5 m/s, MARGINAL at 10 m/s, VETOED at ≥ 15 m/s. Priors, named constants. 10 m wind unchanged.
- Count the load (rule 6). Extend the isolation test. Tests convert the fixture's mph.

### Phases 2 and 3 build spec (2026-10-30, after 1b merged; supersedes the two sketches above)

**Owner decisions (2026-10-30):** build both now, one PR each, Phase 2 first; Option B **yes**; night
window **about 21:00 to 05:00 local**. The sketches were written for the old calculator. Since 1b the
score that matters is `InversionScoreCalculatorV2`, which has no 15–80 % low-cloud gate (sea evidence
replaced it). So both phases live **in V2 only**:
- The old `InversionScoreCalculator` stays byte-for-byte as it is, since it is the revert reference
  and the stored `inversion_score_v1`.
- Sites without a valley floor see no change.
- Mist is untouched (rules 1–5): nothing reads or writes a mist input, and `FORECAST_PARAMS` and
  `MistSlot` are unchanged. Each PR extends `ValleyMistInversionV2IsolationTest` with its new inputs.

All new readings come from the **valley profile request** (same call, more variables); there is no new
request. Every new variable is nullable: a missing value means "no night term" or "no wind cap", never a
failed profile. Terms and caps stay whole numbers (revision 8). Every threshold is a named constant and
a prior.

**Phase 2: the clear night (sunrise only).**
1. *Data.* Add `cloud_cover_mid` and `cloud_cover_high` to `INVERSION_PROFILE_PARAMS` (15 → 17).
   - Add `past_days=1` to the profile request. A T+0 sunrise needs the previous evening, and today
     the request starts at 00:00 UTC.
   - `InversionProfile` gains a **night slice** beside the event slice: every hour whose
     Europe/London local time falls in [21:00 of the evening before the event date, 05:00 on the
     event date]. A slot earlier than 05:00 local ends the night at the slot.
   - The night slice keeps per hour: mid, high and low cloud, the valley 2 m temperature and dew
     point, and the valley wind.
   - A night slice with fewer than 6 hours that have mid and high cloud is "no night data".
   - SUNSET gets no night slice; the inversion is a dawn subject.
2. *Night cloud* = the mean over the night hours of max(mid, high). Low cloud is **not** counted
   against the night, because valley low cloud forming overnight is the fog itself (18 Oct 06:00 had
   54 %).
3. *Cap, never an added point* (sketch: an additive term would bring back "calm saturated dawn reads
   STRONG"):
   - night cloud ≥ `NIGHT_OVERCAST_PERCENT` = 70 → **cap 6** ("overcast-night");
   - ≥ `NIGHT_PARTLY_PERCENT` = 40 → **cap 8** ("cloudy-night");
   - otherwise no cap. No night data → no cap.
4. *Option B (owner: yes).* A **clear, calm, moist night** means all three of:
   - night cloud < 40;
   - valley wind ≤ `FOG_CALM_WIND_MS` (2 m/s) in at least half the night hours;
   - valley gap (T − Td) ≤ `NIGHT_MOIST_GAP_C` = 2 °C in at least one night hour.

   It is read from the valley cell, not from mist's band. Where it holds:
   - (a) sea evidence is at least 1 (`SEA_PARTIAL`; caps "night-sea");
   - (b) it counts as fog evidence for the surface-based regime, so a viewpoint ≥ h0 + 100 m is edge
     (cap 8), not unconfirmed (6).

   It never lifts any cap, and the raise cap (< 600 m, at most old + 1) still applies.
5. *Prompt.* When V2 drove the score, the existing `Warm layer:` line gains a short clause, e.g. "after
   a clear, calm night" or "under a cloudy night (cap 8)". The fallback path stays byte-identical.
6. *Tests.* Clear, partly and overcast nights at the 40 and 70 boundaries; no night data; the local
   window across the BST/GMT change (last Sunday of October and March); a slot before 05:00. Option B on
   and off, and each of its three conditions failing alone. Sunset has no night term. The six fixture
   rows: report any change; the fixtures have no mid/high night series, so expect "no night data" and
   no change. Plus a 2b2-style test fixture extended by hand with a night series (labelled synthetic).

**Phase 3: wind at summit height.**
1. *Data.* Add `wind_speed_{975,950,925,900,850}hPa` to `INVERSION_PROFILE_PARAMS` (17 → 22). The
   request already sets `wind_speed_unit=ms`.
2. *Level.* At the event slot, take the level with valid wind and height whose geopotential height is
   nearest the viewpoint height E; a tie goes to the higher level. No valid level → no wind cap.
3. *Cap:*
   - ≥ `SUMMIT_WIND_VETO_MS` = 15 m/s → **cap 6** ("summit-wind");
   - ≥ `SUMMIT_WIND_MARGINAL_MS` = 10 → **cap 8**;
   - otherwise none.

   The 10 m valley wind term is unchanged.
4. *Prompt.* When the cap binds and V2 drove the score, the `Warm layer:` line adds "wind across the
   top about N m/s at the X hPa level".
5. *Tests.*
   - Nearest-level choice, including the tie and null levels.
   - Both caps at their boundaries (9.9, 10.0, 14.9, 15.0).
   - Fixtures 2a, 2b2 and 2c carry wind at 975/950/925 hPa in m/s. Pin what they compute and report
     any row change; they have no 900/850 wind, so the nearest-level rule must cope with that.
6. *Load.* 22 variables over 8 days is about 2.2 call-equivalents per point, roughly 30 sites, one or
   two calls per run. Note it under rule 6.

**Both PRs.** Docs: `conditions.md` (the night cap, Option B, the wind cap), `pipeline.md` (`past_days`,
the variable count) and the changelog. No migration: the stored columns are unchanged, and the log
line's `caps=` already names every cap.

### Phases 2 and 3 spec revisions after two reviews (2026-10-30; these override the build spec above)

A physics review re-ran the night rules on every night we hold. The rules as drafted got the evidence
backwards:
- *4 Nov Keswick* (murky, no inversion) read a clear night, because its 71–98 % low stratocumulus
  deck was excluded. Option B fired.
- *15 Jan Glenridding* (confirmed) read 69.6 %, nearly overcast, from cirrus alone.
- *29 Oct Stainton (mist) and Keswick (none)* were indistinguishable.

An integration review found the shared-request, carrier and slice problems listed under "Code" below.

**Phase 2: night cloud.**
- *Per night hour:* night = max(mid, ½ × high, lid). The lid is that hour's valley low cloud when its
  valley visibility is ≥ 5 km, else 0. A low deck above good visibility is a lid that stops the
  cooling; low cloud with poor visibility is the fog or sea itself.
- *Which hours count:* only hours with both mid and high non-null; a null low or visibility makes the lid
  0. The mean is of the **unrounded** values.
- *No night data:* fewer than 6 counted hours, or none before local midnight (a half night).
- *The window:* [21:00 local on the evening before, 05:00 local] inclusive. A slot earlier than 05:00
  ends it at the slot, inclusive. DST nights have 10 hours (October fall-back) and 8 hours (March);
  tests pin both counts.
- *Caps by regime:*
  - **Surface-based:** the full measure, ≥ 70 → cap 6 and ≥ 40 → cap 8.
  - **Elevated:** only the night's mean MID cloud, ≥ 70 → cap 8. Elevated stratus seas are held up by
    subsidence and cloud-top cooling and survive cirrus (15 Jan held under 100 % cirrus); frontal
    altostratus is what threatens them.
  - **No layer:** nothing; it is already capped at 6.
- *Same nights under these rules:* Keswick 4 Nov 47.3 (cap 8); Glenridding 34.8 (none); Stainton
  61.4 (cap 8); Keswick 29 Oct 70.7 (cap 6); Scales 15 Oct 0.6 (none). These are priors from a handful
  of nights. The plan notes "longest clear run of at least 3 h" as an alternative, left to evidence.
- *Data caveat:* the historical-forecast files have mid cloud at 0 throughout (a model artefact), so
  their night figures are effectively high cloud only.

**Phase 2: Option B, tightened and narrowed.** A clear, calm, moist night means all three of:
- night < 40;
- valley wind ≤ 3 m/s (`WIND_LIGHT_MS`) in at least half the night hours that have a wind reading
  (2 × calm ≥ n);
- valley gap ≤ 1 °C (`FOG_GAP_CELSIUS`) in at least one night hour.

Its only effect is to count as **fog evidence for the surface-based regime**: a viewpoint ≥ h0 + 100 m
becomes EDGE (cap 8) instead of UNCONFIRMED (cap 6). It does **not** raise the sea term; that was the
draft's (a), dropped because it could lift a clear summit to STRONG with no sea evidenced. It never
removes or raises the night, wind, in-cloud, weak, no-v1 or raise caps. The old sketch's
"`cloud_cover_low` < 15 % at the event" condition is deliberately dropped. Required tests:
- an elevated clear summit with Option B true and sea 0 stays at 8;
- each of Option B's three conditions failing alone.

**Phase 3 (revised now, built after Phase 2 merges).**
- Wind applies to the **elevated regime only**. The surface-based regime is already covered by the
  10 m valley wind term, and a low-level jet over a surface inversion is the classic fog set-up.
- *Level:* the larger of the wind at the layer's base level and at the next valid level above it, at
  the event slot. The churn happens at the cloud top, in the layer's lower part (§8), and wind above
  a strong inversion does not mix down.
- *Caps:* ≥ 12 m/s → cap 8; ≥ 18 → cap 6. These are priors: confirmed Helvellyn had 10–12 m/s at
  925 hPa from 05:00 to 08:00, and we have no observed case of wind destroying a sea.
- Levels must pass the same ≥ h0 + 50 m filter as the walk.

**Code (both phases).**
1. *Scope `past_days`.* `past_days=1` is a parameter on the 4-argument `fetchForecastChunk`, passed only
   by `fetchInversionProfileBatch`. The main, pressure-level and generic batches send none
   (`AstroConditionsRefreshJob` and `conditions.md` rely on that). A test asserts both.
2. *Separate night slice.* The night hours go in a **separate** `nightHours` component, built in
   `sliceForEvent` from the whole profile (empty for SUNSET and the whole-forecast profile).
   `hours()` stays exactly the event window: the walk, `fogEvidence` and `minVisibility` must not see
   the night.
3. *Constructors.* Keep delegating constructors at today's arities for `InversionProfile`, `Hour`,
   `Level` (Phase 3) and `InversionV2Result` (13 arguments), so existing tests compile unchanged.
   Phase 3 adds the five `wind_speed_*hPa` fields to `OpenMeteoForecastResponse.Hourly`.
4. *Carrier fields.* `InversionV2Result` carries what the prompt and log need:
   - night %, night mid %, Option B, whether the night cap bound;
   - (Phase 3) wind m/s, hPa level, whether the wind cap bound.

   `withStorage` and `withCaps` copy them. The `[INVERSION v2]` line gains `night=<%> optionB=<b>`
   (and later `wind=<m/s>@<hPa>`); its exact-string test is updated deliberately.
5. *`caps` recording.* A new cap enters `caps` **only when it binds**, i.e. changes the value. Option B
   is recorded as `night-fog` only when it turned UNCONFIRMED into EDGE. Order: clearance, weak,
   in-cloud, night, wind, then the augmentor's no-v1 and raise. The six fixture rows' existing caps
   strings therefore do not change.
6. *Prompt.* "Binds" means the score before the cap was above it. The block shows only at a stored
   score ≥ 7, so only cap-8 and Option B clauses can appear. Clause order: night, then wind. With
   nothing bound, the V2 line is byte-identical, so the existing `PromptBuilderInversionV2Test`
   strings and the golden masters are untouched.
7. *Dates and zones.* Event date via `ForecastHorizon.civilDate(...)`; hours converted with a `LONDON`
   ZoneId constant (as `TideWording` does). No `Clock` is needed, because these windows are
   event-relative.
8. *Fixtures.* All three carry a full night: Blencathra 1.0 %, the 451 m site 2.8 %, Skiddaw and
   Latrigg 0 %, Helvellyn 69.6 % high-only, so its mid night is 0. Pin each row's night values and
   Option B flag; no score or caps string should change (Option B touches only surface-based rows, and
   no row is surface-based). Report any difference.
9. *Load.* Weight per point goes 1.5 → 1.7 → 2.2 (about 45 → 51 → 66 call-equivalents per run at 30
   points; `past_days` adds nothing under 14 days), about +21 % on the main fetch, up from +14 %.
   Update the rule-6 note, `conditions.md` (variable count, +%) and `pipeline.md` (`past_days`).

### Phase 4 (optional, owner sign-off): sky above the sea at dawn

High cloud does not decide whether an inversion forms; it decides the light on it, which Claude already
judges (mid/high cloud as canvas). The change would be one sentence in the system prompt's CLOUD
INVERSION GUIDANCE. Recommendation: do not build unless outcome ratings show inversion mornings
under-rated for colour. Never add high cloud to the formation score.

### Phase 5: shallow seas from the fells (2026-11-03, owner asked; prompted by the 31 Oct Langdale miss)

**Why.** On Sat 31 Oct 2026 a fog sea filled Great Langdale (§8), and nobody was told. Two things stand in
the way, and either one alone is enough to block the alert:

1. **The alert needs 9, and nothing reaches 9.** The hot topic (`InversionHotTopicStrategy`,
   `STRONG_SCORE_INCLUSIVE = 9`) fires only on STRONG. Production, 1 Oct to 6 Nov 2026, every
   inversion-scored slot (owner query, 2026-11-03): **0 days with a 9**, and **7 days with an 8**, one to
   three sites each (4 Oct Gummer's How, Tarn Hows, Wise Een Tarn; 18 Oct Cat Bells, Latrigg, Yew Crag;
   21 Oct Cat Bells, Innominate Tarn, Warnscale Bothy; 22 Oct Malham Tarn; 31 Oct Embsay Crag, Side Pike;
   1 Nov Embsay Crag; 2 Nov Highshield Crags). Under v2 this is by design for the roster: a site under
   600 m cannot pass `CLEAR` (the level above the base sits at 640–690 m), so 8 is its ceiling (§4,
   1b spec revisions), and the raise cap stops v2 lifting a v1 score under 7 to 9. So **for every
   roster site the alert cannot fire**. Only the three summits (264–266) can reach it.
2. **v2's `in-cloud` cap reads the sea as the viewpoint's own cloud.** `viewpointInCloud` takes the
   viewpoint cell's low cloud (a 0–2 km total) and visibility. A fell-top cell is mostly valley, so on
   the 31st it reported the fog below the summit: Lingmoor 92% and 4,820 m, Side Pike 98% and 2,920 m.
   On the replay v2 would have scored both 6, under v1's 8.

**The evidence that fixes 2: cloud cover at each height.** Open-Meteo serves `cloud_cover_<level>hPa` with
`geopotential_height_<level>hPa`. Linear interpolation in height between the two levels around the
viewpoint gives the cloud at the viewpoint's own height. Fetched 2026-11-03 (historical-forecast, the
valley-floor column; raw in the session scratchpad, to be saved beside `4-langdale-2026-10-31.json` at
build):

| Case | E | Levels at the slot, height m (cloud %) | Cloud at E | Today's `in-cloud` | New test (≥ 80%) |
|---|---|---|---|---|---|
| Lingmoor, 31 Oct 2026 08:00 (a sea, seen) | 469 | 260 (70), 468 (32), 682 (0) | 32% | **binds (wrong)** | lifted: raw 8 (`edge`), **stored 7** by the raise cap, **8** under 5b's raise-cap rule (below) |
| Side Pike, same | 362 | as above | 51% | binds | lifted, but `inside(6)` still binds |
| Skiddaw-like, 4 Nov 2024 08:00 (in cloud, seen) | 911 | 435 (17), 648 (55), 864 (76), 1,086 (100) | 81% | binds | **binds** ✓ |
| Latrigg, same | 368 | as above | 12% | none | none |
| 451 m site, 15 Oct 2025 07:00 (false positive) | 451 | 262 (0), 470 (45), 683 (32) | 41% | none | none (`inside(6)` holds it) |
| Blencathra, 15 Oct 2025 07:00 | 868 | 470 (38), 684 (11), 903 (0) | 2% | none | none |
| Scafell Pike, 15 Oct 2025 16:00 | 978 | 675 (27), 894 (0), 1,122 (0) | 0% | none | none |
| Helvellyn, 15 Jan 2025 09:00 | 950 | 469 (32), 682 (0), 902 (0) | 0% | none | none |

So the new test changes only the case it should (interpolation checked by hand in review: Lingmoor
31.9%, Side Pike 51.4%, Skiddaw 81.1%). **Fragile:** Skiddaw sits at 81% against an 80% line; pin it in
the fixture test and list it with the other fragile thresholds in the calculator's Javadoc. These columns
are the historical cells without `elevation=`, as in Phase 1a.

**⚠️ The raise cap also blocks the 31st (review blocker, 2026-11-03).** `ForecastDataAugmentor` stores at
most `old + RAISE_CAP_POINTS` (1.0) for E < 600 m. Lingmoor's v1 was 6, held there by v1's own low-cloud
veto (`InversionScoreCalculator`: low cloud above 80% caps at 6), which reads the same viewpoint cell and
makes the same mistake. So with the level-cloud test alone, v2 raw 8 is stored as **7**, below 5a's alert.
Side Pike fares worse under v2 than v1 (8 → 6, `inside`), and v2 may lower freely. **So 5a and 5b
together catch the 31st only with 5b's raise-cap rule.**

**Evidence that the roster's best is 8 (topic log, `topic_daily_log`, owner query 2026-11-03).**
`INVERSION_CALC` was `present = f` in every region, 30 Oct–2 Nov; the intensity (the best score) was 8 in
the Lake District on 31 Oct, in the Dales on 31 Oct and 1 Nov, and in Northumberland & Tyneside on 2 Nov.
`MIST_CALC` was present in the Lake District on 31 Oct (8.17): a valley-mist topic most likely ran that day,
for valley-floor sites, not for the fells above the sea.

**Before building: recount the 8s on v2 rows only.** The 7-in-31 figure is mostly v1 (every 31 Oct sunrise
row was v1). Run on production and record the result here; it decides whether 5a's volume is acceptable:

```sql
SELECT s.evaluation_date, s.event_type,
       count(*) FILTER (WHERE s.inversion_score >= 8) AS stored_8_plus,
       count(*) FILTER (WHERE s.inversion_score_v2_raw >= 8) AS raw_8_plus,
       string_agg(DISTINCT l.name, ', ') FILTER (WHERE s.inversion_score >= 8) AS sites
FROM slot_atmosphere s JOIN locations l ON l.id = s.location_id
WHERE s.inversion_score_v2_raw IS NOT NULL
GROUP BY 1, 2 ORDER BY 1, 2;
```

**Result (owner, 2026-11-03; v2 rows 31 Oct–6 Nov, of which 4–6 Nov are still forecasts and will be
rewritten).** Sunrise only, since the topic is sunrise-only:

| Sunrise | Stored ≥ 8 | Raw ≥ 8 | Sites stored ≥ 8 |
|---|---|---|---|
| 31 Oct | 0 | 2 | none (the raise cap held both) |
| 1 Nov | 1 | 4 | Embsay Crag and Reservoir |
| 2 Nov | 1 | 2 | Highshield Crags |
| 3–5 Nov | 0 | 0 | none |
| 6 Nov | 0 | 2 | none |

So **5a alone** would have fired on 2 of 7 mornings, one site each. 5b's raise-cap rule relaxes the cap only
where the level-cloud test found the viewpoint clear, so **5a + 5b** lies between the stored and raw
columns: at most 4 of 7 mornings, two to four sites. Raw ≥ 8 is the upper bound. One week is a first look,
not a rate; the build PR should log how often the raise-cap rule applies so the real figure can be read
after a month. The two raw 8s on the 31st sunrise are v2-scored sites other than the three Langdale fells
(all three were v1 that morning); naming them needs one more query, not needed for the decision.

#### 5a. Alert at 8, in its own words (backend; one PR)

- `InversionHotTopicStrategy` fires on `effectiveInversionScore() >= 8` (a new named constant, e.g.
  `ALERT_SCORE_INCLUSIVE = 8`; `STRONG_SCORE_INCLUSIVE` stays 9 and keeps its other readers).
  `effectiveInversionScore()` falls back to Claude's `forecast_score` echo for an unscored slot, so an
  echoed 8 now fires the topic too; test that path.
- Wording (**decided 2026-11-03**): the title stays "Cloud inversion". 9 or more keeps today's "Strong
  inversion likely at elevated locations"; 8 says **"Inversion possible: valley cloud may sit below
  elevated viewpoints"** (region-neutral: the 8s include the Dales and Northumberland, not only fells).
  The topic never says "likely" or "strong" on an 8.
- **Summits share the 8 tier (decided 2026-11-03).** One rule by score for every site. On a date with
  both, the card keeps the two groups apart: the 9s under the strong line, the 8s under the "possible"
  line, never an 8 site listed under "Strong inversion likely". `PerDateHotTopicBuilder.perDate`
  takes one fixed detail string, so the per-date wording is set with `HotTopic.withDetail` in the
  strategy's `attachFacts` step.
- **Unchanged:** the prompt's bands (`PromptBuilder.InversionPotential`, 9–10 STRONG, 7–8 MODERATE), the
  0–10 scores, the 600 m design ceiling, freshness, sunrise-only, the simulation gate, and the two-question
  rule (a stability skip or stand-down never silences it). Backend only: nothing in `frontend/src` assumes
  an INVERSION topic means STRONG (checked: `topicPalette.js`, `windowFirstTopics.js`).
- **Readers of the threshold** (checked in review): `InversionHotTopicStrategy` (moves to 8) and
  `TopicDailyLogJob`'s `INVERSION_CALC` presence (stays at STRONG: it is history, and changing it would
  break the series; add an 8+ count only if the owner wants it). `HotTopicGlanceDecorator` and
  `AskToolSchemas` carry no STRONG wording, so nothing changes there. `HotTopicSimulationService` hard-codes
  "Strong inversion forecast…": add an 8-tier template beside it. Coming up has no inversion condition any
  more (`ComingUpConditionsBuilder` was deleted), so nothing to change there.
- Look again at `TopicRarity` (INVERSION at rank 9) once the v2 recount above is in.
- Tests: an 8 fires with the weaker wording; a 9 keeps the strong wording; a 7 does not fire; the
  mixed-date case (8 one day, 9 the next) words each date by its own best score; an echoed 8 fires; the
  simulation's 8 template.

#### 5b. Cloud at the viewpoint's height replaces the cell test (backend; one PR, after 5a)

- **Fetch.** Add to `OpenMeteoClient.INVERSION_PROFILE_PARAMS`: `cloud_cover_1000hPa`, `cloud_cover_975hPa`,
  `cloud_cover_950hPa`, `cloud_cover_925hPa`, `cloud_cover_900hPa`, `cloud_cover_850hPa`, and
  `geopotential_height_1000hPa` (22 → 29 variables; weight per point about 2.2 → 2.9, so roughly 66 → 87
  call-equivalents a run; update §3 rule 6's running total). All seven ride the profile request, so a
  refusal of any one fails the whole profile and v2 falls back to v1 everywhere: **before building, prove
  the exact parameter string against `/v1/forecast` with `elevation=` and `past_days=1`** (the plan's own
  fetches used historical-forecast). Nothing in the main fetch or the mist inputs changes. **Do not add
  `temperature_1000hPa`**: it would add a point to the layer walk and move every fixture row. The 31st's
  1000 hPa temperature (7.1–7.5 °C, still cooling with height) would not have moved its base anyway.
- **Parse.** `OpenMeteoForecastResponse` has fields only for 850–200 hPa cloud and ignores unknown JSON, so
  without new fields the data is silently dropped and 5b always falls back: add the seven fields.
  `InversionProfile.from` builds levels from `PRESSURE_LEVELS_HPA` (975–850); add 1000 hPa as a level with
  cloud and height and a null temperature. `InversionProfile.Level` gains a nullable `cloudCoverPercent`
  (keep the older constructors). `InversionProfileTest` asserts five levels with 975 first: update it, and
  the `Hour` Javadoc. The walk drops null-temperature levels and `summitWind`'s base is always a
  temperature level above 1000 hPa, so neither changes (checked in review).
- **The test.** `viewpointInCloud` becomes: at the event slot, take the levels with cloud and height at or
  above the valley floor `h0` (not `h0 + MIN_LEVEL_ABOVE_FLOOR_M`: this is cloud, not a temperature
  point), interpolate linearly in height to E, and say in cloud when that is **≥ 80%**
  (`VIEWPOINT_CLOUD_PERCENT`). **When E is not bracketed by two such levels, or the slot has no level
  cloud, fall back to today's cell test** (low ≥ 80% and visibility under 5 km), so missing data never
  removes the cap. Known gap: a site below the 1000 hPa height (about 255–260 m on the cases above) is never
  bracketed and always falls back, so the original failure stays for sites of about 200–260 m. Stated,
  not fixed.
- **The raise-cap rule (fixes the blocker; option B, decided 2026-11-03).** When the level-cloud test
  decided the viewpoint is clear (E bracketed, cloud at E under 80%), the raise cap is **skipped** for that
  slot; everywhere else (the test fell back to the cell, or it said in cloud) the raise cap is unchanged.
  Lingmoor, 31 Oct: raw 8 (`edge`), **stored 8**, so 5a's alert fires. Why B and not recomputing v1
  without its low-cloud veto (option A, the first draft): A's remaining guard is chiefly v1's 925 hPa
  against the viewpoint cell's own 2 m temperature, the very comparison v2 replaced; and under v2 a site
  below 600 m cannot exceed 8 anyway, so B can at most lift a 6 or 7 to 8, and only where v2 measured a
  warm layer from the valley floor and the viewpoint stands above the cloud. Record the skip in the caps
  text (e.g. `raise-skipped(level-clear)`) so it is visible in the v2 log line.
- Log the cloud at E, and whether the raise cap was skipped, with the existing v2 log line; the build's
  first month of these lines is the real alert rate.
- **Tests.** Save the level-cloud JSON as new sidecar files under `docs/engineering/inversion-v2-data/`
  and the test resources (do not re-fetch the existing fixtures). The six `InversionV2FixtureTest` rows run
  with their sidecars and keep identical outcomes; one extra test runs them without sidecars and proves
  the fallback. Add the 31 Oct Lingmoor and Side Pike rows, pinning **stored** as well as raw (Lingmoor
  stored 8, Side Pike 6). Unit tests: interpolation, E exactly on a level, the bracketing fallback, E below
  the lowest level, a level below the floor, null cloud, Skiddaw's 81%, and the raise cap skipped (level test clear) and kept (fell back, or in cloud).
  The Brathay and Penrith mist guards (`ValleyMistInversionV2IsolationTest`) must still pass.
- **Not in 5b:** the `inside` cap for Side Pike. The model's own deck reached about 420–470 m that
  morning, so `inside` agrees with the model; the photographer at 395 m says the real top was lower. That
  is model resolution, not a rule to change on one morning.

**Recheck, 2026-12-27 (before building; 5a is merged, #1652, and none of 5b is built).** Corrections to the text above:

- Raw ≥ 8 is **not** an upper bound: raw is taken after the `in-cloud` cap, so the slots 5b would release are not in it.
- Option B can lift more than a 6 or 7: a v1 score of 4 is stored as at most 5 today and could become 8. Where the slot is
  rated, that puts the inversion block in the user message, so option B as decided needs the owner's Sky Eval.
- Six new response fields, not seven: `cloud_cover_850hPa` is already parsed. The raise cap now lives in
  `InversionAugmentation`.
- The level-cloud readings in the table were left in a session scratchpad and are gone; they must be fetched again.
- `photocast.inversion.v2.enabled` turns off all of v2, so 5b wants its own switch.

**Proposed, owner to decide.** First count, on production, the mornings the old `in-cloud` test held down; build only if at
least three separate mornings would newly alert and the known negatives (Skiddaw 4 Nov 2024, the 451 m site 15 Oct 2025)
stay capped. If built, **narrow** option B: skip the raise cap only where the old `in-cloud` test fired and the level-cloud
test overruled it. Lingmoor still stores 8, and rated slots are almost untouched, because the old test needs visibility
under 5 km, which triage already stands down.

**Order and gates.** The v2 recount first; then 5a (small, and it makes the roster's 8s visible at all);
then 5b. Each PR runs the backend ladder, updates `conditions.md`, adds a `changelog.d/` entry, and is
built by Sonnet per CLAUDE.md. Revert: 5b by `photocast.inversion.v2.enabled` (config, no deploy); 5a by
setting the constant back (a deploy).

**Decisions for the owner (all decided 2026-11-03, owner accepted the recommendations).** (a) The 8-tier
wording: "Inversion possible: valley cloud may sit below elevated viewpoints", under the existing "Cloud
inversion" title. (b) The raise cap: option B, skipped where the level-cloud test decided the viewpoint is
clear. (c) The summits share the 8 tier, with 9s and 8s kept in separate groups on a shared date.

**Related evidence for §7 decision 3 (`overlooks_water` vs an `overlooks_valley` flag).** Hadrian's Wall,
2 Nov 2026 SUNRISE (owner query, 2026-11-03): of 13 sites in the stretch, only the three with
`overlooks_water` are inversion-scored: Highshield Crags 8 (v1 8, v2 8), Steel Rigg & Winshield 7 (v1 6,
v2 raw 8, the raise cap holding it to v1 + 1), Cawfields 7 (v1 8, v2 7). Nine sites scored valley mist
LIKELY (7.08–8.32), Sycamore Gap and Highshield highest. Crags that look down on the Tyne Gap's valley fog
(Sycamore Gap, Housesteads, Peel Crags, Hotbank, Cuddy's) are never inversion-scored because they overlook
no water. Not part of Phase 5; it argues for deciding §7.3.

---

## 5. Considered and left out

- **Surface pressure as a term.** High pressure brings clear, calm and a warm cap, each scored directly.
- **Relative humidity.** The gap again.
- **MWIS as an input.** Human-written, no API. Use it to check scores by hand (§6).
- **Night length.** Captured by the night window.
- **Steam fog for mist** (water warmer than air). No lake-temperature source; a later, mist-only idea.
- **Recent rain for inversion.** Deferred until Phase 2 shows whether the night terms are enough.

---

## 6. Validation without going out

The owner cannot get out often enough to test, so validation is built from data the system already has
or can fetch:

- **Side-by-side logs** (Phases 1–3): the old score is still computed and logged beside the live new one every day.
- **Automatic reanalysis check** (if 1a confirms the archive serves ERA5 pressure levels): after each
  morning, fetch the reanalysis profile at the site and record whether the warm layer the forecast
  promised was there. ERA5 cannot see valley fog (31 km), but it can confirm the cap; this follows the
  V175 "recorded, never required" pattern of `cloud_verification`.
- **Dated public reports** (§8), turned into fixtures from the historical-forecast API.
- **Other readers' ratings**: the `seen` tag `INVERSION` on "How was it?" (V187).
- **MWIS by hand** when convenient: their "cloud inversion likely" days against the side-by-side log.

Superseded 2026-10-30: each phase goes live on merge; this evidence decides whether to keep it or flip the switch back.

---

## 7. Decisions for the owner

1. **Surface reference** (after 1a): a valley-floor point per site, or `elevation=` re-request, or accept
   the fell-top reference. Each extra sample costs Open-Meteo load. The owner's lean (2026-10-29): a
   valley-floor height per site, auto-suggested in the location editor and confirmed by hand (Phase 1-pre).
2. **Option B** (Phase 2): may a clear, calm, moist night stand in for the low-cloud deck? Recommended:
   yes, inversion's own reading.
3. **`overlooks_water`**: keep, or add a hand-set `overlooks_valley` flag? Recommended: the new flag.
4. **Night window** (Phase 2): T−3h or ~21:00–05:00. Recommended: the longer window.
5. **Phase 4**: recommended not yet.
6. **High viewpoints** (2026-10-30, from §8): both confirmed inversion mornings topped out at about
   700–900 m, above every roster site. Add a few summits (Blencathra, Helvellyn, Skiddaw, Scafell Pike,
   Red Pike) as inversion viewpoints, or accept that the roster scores shallow valley fog only?
   **Decided 2026-10-30: both.** Score shallow valley fog for the 200–600 m roster AND add high
   viewpoints. Added the same day by the owner (direct `INSERT`, region 3, sub-region copied from a
   neighbour, `overlooks_water`, sunrise and sunset, LANDSCAPE, OS summit heights): **264 Helvellyn
   (950 m), 265 Scafell Pike (978 m), 266 Blencathra (868 m)**. Grid cells left for the nightly
   `GridCellBackfillJob`; no Bortle. Until 1b they are scored by today's calculator, whose 925 hPa
   comparison happens to sit near summit height (right on 15 Oct at Blencathra, vetoed by cloud on 4 Nov
   at Skiddaw); 1b scores them properly.
7. **Switch-over** from shadow, per phase. **Decided 2026-10-30: no shadow; live on merge, with a revert switch and the old score logged alongside.**

---

## 8. Measurements and candidates (to be filled)

- **Production query (2026-10-30, owner, read-only `COPY` from `goldenhour-db`):** 26 enabled sites are
  inversion-eligible, 200–597 m, exactly the V86 set. **No enabled site is `mist_prone`**: the query asked
  for inversion-eligible OR mist-prone, and returned only the 26, all with `mist_prone = f`. Two
  consequences:
  1. **There is no overlap today**, so no inversion change can reach mist through Claude's echo. The
     Phase 0 prompt-isolation test still matters, because the overlap appears the moment a site is ticked.
  2. **Valley mist is dormant in production.** `augmentWithValleyMist` scores only flagged sites, so the
     calculator, the "Valley mist" hot topic, the Coming up condition, the triage exemption, the prompt
     block and the `MIST_CALC` log have nothing to work on. The valley-mist plan's Q5 shortlist (the
     Brathay, Rydal, Grasmere, Buttermere, the Derwent Water shores, the Dales sites, the Hadrian's Wall
     sites) was never ticked. That is an owner action in the location editor, not code.
     ⚠️ Three Wall sites on that shortlist are also inversion-eligible here (Steel Rigg & Winshield Crags
     345 m, Highshield Crags 300 m, Cawfields 250 m): ticking them creates the overlap at once.
  3. **Ticked the same day (2026-10-30, owner, `UPDATE … RETURNING`, 37 rows):** ids 156, 177, 175, 166,
     169, 173, 189, 190, 194, 197, 159, 182, 179, 168, 157, 165 (Lakes shores, tarns, valley floors);
     111, 102, 114, 136, 141, 137, 131, 132 (Dales); 223, 213, 214 (Northumberland); 41, 46, 43, 45, 48,
     49, 50, 42, 44, 47 (Hadrian's Wall). Left out on purpose: Rydal Cave and Rydal Grotto (shot from
     inside), Surprise View (a viewpoint above the lake), Bothal Woods (woodland has its own mist path);
     Lamley Viaduct did not match. **Five sites are now both mist-prone and inversion-eligible**
     (Malham Tarn, Tarn Hows, Cawfields, Steel Rigg & Winshield Crags, Highshield Crags), so the Phase 0
     prompt-isolation test now guards a live case. Many ticked sites have no `elevation_m`; mist does
     not need it, and Phase 1-pre's backfill will fill it.
- **1a profiles: reported mornings** (owner, 2026-10-30, historical-forecast API; raw files in
  `docs/engineering/inversion-v2-data/`). Each fetch is a summit plus valley points. **All three dates were
  checked against the original posts by the owner (2026-10-30)**, which corrected two of them (below).
  Reversals are "level minus the point's own `temperature_2m`", with each level's geopotential height.
  - **(a) 15 Jan 2025, Helvellyn, inversion reported (date confirmed).** The UKC thread: the Helvellyn
    fell-top assessor reported "cloud inversions putting on a great show"; one poster thought the top
    "looked quite low, sub 700 m"; from Helvellyn at about 11:00 the cloud was "surging over" Fairfield
    (873 m) with Cofa Pike (820 m) poking out, and the north almost clear. ⚠️ The "677 m" in the first
    draft was a misreading: 676 m was the poster's own height in the Howgills, where they "failed to break
    the inversion". **Reported cloud top: roughly 700–870 m, varying across the fells.** Valley (Glenridding,
    161 m) at 09:00: 975 hPa −0.8 at 469 m, 950 −0.1 at 682 m, 925 +0.8 at 902 m; earlier hours 950
    +0.6..+1.3, 925 +1.5..+2.6. Thirlmere (260 m) the same shape. Valley visibility 180 m at 06:00 (fog),
    low cloud 23–63%. **The warm layer starts at about 470–680 m and runs to about 900 m; the reported top
    sits inside it.**
  - **(b) Wednesday 15 Oct 2025, inversions reported (date corrected).** The Cumbria Crack article is
    dated 17 Oct but describes "this week": Scafell Pike on Wednesday EVENING ("stayed until dark"),
    Blencathra (868 m) on Wednesday MORNING from 05:30, Red Pike (755 m) from Buttermere on an unstated
    day. Re-fetched for 14–16 Oct with 900 hPa added and Blencathra plus Scales below it
    (`2b2-scafell-blencathra-2025-10-15.json`; the first file, `2b-scafell-2025-10-17.json`, is the wrong
    two days and is kept only as a 16–17 Oct record).
    - Morning, 07:00 (sunrise slot), Keswick 92 m: 975 −2.3 at 470 m, 950 −3.1 at 683 m, **925 +0.2 at
      903 m, 900 +2.3 at 1,130 m**, 850 +1.2. Temperature falls to about 680 m then rises 3.3 °C by 900 m:
      **warm-layer base between about 680 and 900 m, top near 1,130 m.** Valley low cloud 78% (it formed
      between 05:00 and 06:00 after a clear night: 2–11% at 03:00–05:00). Scales (152 m) the same shape.
      **Blencathra's summit cell (836 m): 0–12% low cloud, 10 km visibility: above it.** Matches the
      report.
    - Evening, 16:00 (sunset slot), Wasdale 163 m: 950 −4.1 at 675 m, 925 −2.1 at 894 m, 900 +0.6 at
      1,122 m; valley low cloud 97%. Base again about 680–900 m. Scafell's summit cell (961 m) 89% low cloud
      at 16:00, 41% at 17:00: **the top was close to the summit**, consistent with a viewer on the top.
    - Tuesday 14 Oct had the same layer (925 +1.2..+3.5 over the valleys); Thursday 16 Oct did not (every
      level to 900 hPa colder over the valleys). "This week" checks out.
  - **(c) 4 Nov 2024, Keswick/Skiddaw, NO inversion (date confirmed).** UKC, 4 Nov 2024: "murky… thicker
    cloud around and above the summits, no sign of inversion"; Wensleydale "cloud base above 600 m but not
    by much… doesn't look like you'd get above the clag"; cloud around the tops in the western Highlands.
    Profile: warm layer between 864 m and 1,552 m (no 900 hPa in this fetch), valley low cloud 80–100%;
    Skiddaw's cell (911 m) 96% low cloud and 2.6 km visibility (in cloud). At 925/850 alone this looks like
    an inversion morning; only the summit cell's cloud says otherwise. **900 hPa is needed** (the 15 Oct
    fetch shows it placing the warm layer well), and the summit's own cloud and visibility are a useful
    second signal.
  - **The summit trap, confirmed.** At the summit points (836–961 m), 975 and 950 hPa sit BELOW the
    ground, and "975 minus surface" reads +3 to +11 °C on every morning, including (c) with no inversion.
    That is the ordinary lapse rate, not an inversion. The 1b rule "skip any level not above the reference
    height" is required, not optional.
  - **What these say about the clearance rule.** The reported cloud tops sit inside the warm layer, near its
    lower part: (a) layer from about 470–680 m, tops 700–870 m; (b) layer from about 680–900 m, Red Pike
    (755 m) and Blencathra (868 m) above it. 1b's clearance should compare the viewpoint with the warm
    layer's BASE (conservatively) and treat the band up to the next level as MARGINAL.
  - ⚠️ **The roster cannot see these seas.** Both confirmed inversion mornings topped out at about
    700–900 m, and every inversion-eligible site is at or below 597 m. **No roster site could have seen
    either.** Two regimes follow, and v2 must keep them apart:
    1. *Deep seas* (stratus under a warm layer at 700–1,500 m, the ones people photograph from summits):
       visible only from viewpoints above about 750 m. The roster has none. Adding a few high viewpoints
       (Blencathra, Helvellyn, Skiddaw, Scafell Pike, Red Pike) is an owner decision (§7).
    2. *Shallow valley fog* (radiation fog tens to a few hundred metres deep, the Latrigg/Cat Bells shot
       over Derwent Water): visible from the 200–600 m roster. Its top sits below 975 hPa (about 450 m),
       so the pressure levels cannot place it; the valley's own surface readings (the mist set-up) are
       the evidence. This argues for Option B (§4 Phase 2) and for not letting a deep-sea reading boost a
       roster site.
  - **A likely false positive today.** On 15 Oct 07:00, scored on the Keswick cell's numbers for a 451 m
    viewpoint, the current calculator gives gap 1.9 → 3, wind 0.9 → 3, low cloud 78% → in band, 1 point
    = 7; boundary layer 85 m < 451 m passes the clearance gate; 925 reversal +0.2 caps at 8 → **7,
    MODERATE: the prompt's inversion block and a rating boost, for a viewpoint that was inside a cloud
    sea topping out at 700–900 m.** (Illustrative: production scores each site on its own cell.) The
    boundary-layer clearance gate is the weak link: 85 m said "clear" while the cloud reached 900 m.
- **1a `elevation=` test (Cat Bells, 451 m; raw file `3-catbells-elevation.json`).** Same coordinates
  (54.568, −3.170), three requests:
  - `elevation=nan` (Open-Meteo's choice): snapped to 54.574, −3.183, **252 m**;
  - `elevation=451`: snapped to 54.556, −3.213, **about 3 km west**;
  - `elevation=80`: snapped to 54.575, −3.152, **80 m** (the Derwent Water shore).

  So the parameter **changes which model cell is used** (it picks a nearby cell of similar height) rather
  than only adjusting the lapse rate. The three cells' temperatures differ by up to 3 °C and not in a
  fixed lapse order (on 30 Oct at 18:00 the 252 m cell was coldest: 6.9 °C against 8.3 at 451 m and 9.6
  at 80 m). Consequences:
  1. **Production's Cat Bells forecast today comes from a 252 m mid-slope cell**, neither the summit
     (451 m stored) nor the lake. The current inversion score compares 925 hPa with that.
  2. `elevation=<valley floor>` **does give a valley-floor cell from the same coordinates**, so the owner's
     idea works, but the chosen cell can be up to a few km away and could be the wrong valley. Phase 1-pre's
     valley-floor suggestion should store the cell's coordinates too, and the editor should show them.
  3. This also explains Stainton's 235 m vs 214 m: different requests snapped to different cells.
- **Model coverage of 975/950 at long lead times:** _pending_ (the historical-forecast API served them for
  all three dates, but that is the short-range model).
- Dated fog-sea mornings (the owner has none of their own; candidates from a web search 2026-10-28, dates
  taken from search summaries because this container could not open the pages; confirm each before use):
  - **15 Jan 2025 (a Wednesday), Helvellyn**: UKC Hill Talk thread "lakes inversion today, Wednesday";
    the Helvellyn fell-top assessor reported inversions; a walker put the cloud top at about 677 m,
    deeper over the south-west Lakes than the north-east. The only candidate with a height.
  - **17 Oct 2025, across the Lakes** including Scafell Pike: Cumbria Crack, "Cloud inversions spotted
    across Lake District" (date from the article URL).
  - **4 Nov 2024, Keswick / Skiddaw: a NEGATIVE case** ("no sign of inversion conditions here"), UKC.
    Worth as much as a positive: the score should read low.
  - Undated, date to be read off the page: Times & Star, "Lake District cloud inversion spotted, Honister
    Pass"; Chris Gouge, "Cloud inversion & Brocken spectres on Helvellyn".
- Observed valley-mist mornings (mist guards, not inversion evidence):
  - **17 Oct 2026, River Brathay**: Mike Ridley's photographs; the Phase 0 fixture (7.03, LIKELY).
  - **29 Oct 2026, A66 near Penrith (Eden valley farmland), about 09:00 GMT**: the owner's own photographs
    from a car. Shallow mist at tree height over open fields, sky visible through it; frost or heavy dew on
    the grass; standing puddles (recent rain); broken cloud overhead, roughly half the sky, low sun
    breaking through. Sunrise about 07:12 UTC, so production reads the 08:00 slot and 09:00 is T+1h in
    the `MistTrend`. Not a riverside site: mist covered the valley floor. **Location and time confirmed
    from the photos' metadata (iPhone Photos info): 09:02–09:08 GMT, WEST of Penrith along the A66** —
    by Ullswater Community College on the edge of Penrith (09:02), Redhills by the Rheged roundabout
    (09:06), and just west of Stainton (09:08, two photos). So the **west point** below is the one that
    matches. The owner fetched both (Open-Meteo forecast API, `past_days=1`, 2026-10-29; pasted
    in the session, not yet saved as a file): east 54.648, −2.687, returned elevation 133 m; west
    54.648, −2.811, returned elevation 235 m.
    - **Same-morning contrast: Keswick, 09:22 GMT, no mist** ("it's clear"; the owner, driving west on
      the A66, about 20 km on). Caveat: 09:22 is 2 h 10 min after sunrise, so it cannot tell "never
      formed" from "already burned off". **Fetched** (second fetch, same session, both points in one
      file: `open-meteo-stainton-keswick-2026-10-27_29.json`; Keswick snapped to 54.593, −3.121,
      returned elevation 92 m). Keswick's night was overcast: mean total cloud 96% from 21:00 to 05:00
      and 73–100% over 05:00–08:00, against Stainton's 81% and 63%; gap 1.1 °C at best. Score:
      clear 0 + calm 1.50 + moisture 2.40 + cooling 0 + wet 0.03 + confirmation 0 = 5.43, **capped at
      3.90 by the overcast veto, NONE**. **So the pair discriminates, the right way round**: POSSIBLE
      where mist was seen, NONE where it was not, for a stated reason (cloud). A genuine contrast, not
      only burn-off timing.
    - **Second fetch of Stainton** (same coordinates, a later model run): returned elevation 214 m
      (235 m in the first fetch; Open-Meteo's reported elevation differs between the two responses
      for the same point, worth knowing for Phase 1a), and the 05:00–08:00 hours moved (cloud 100, 66,
      74, 11 instead of 73, 64, 41, 84). The score did not: 0 + 1.50 + 4.0 + 0 + 0 + 0.25 = **5.75,
      POSSIBLE**. Sunrise 07:05 UTC at both points, so production reads the 08:00 slot. The fixture
      uses this second fetch.
    - **What `ValleyMistCalculator` would say (hand-computed, 08:00 slot, night side 05:00–08:00):**
      east clear 0 (mean total cloud 67.5%) + calm 1.42 (min 2.1 m/s) + moisture 4.0 (min gap 0.3 °C)
      + cooling 0 + wet 0 + confirmation 0.25 (6,880 m) = **5.67, POSSIBLE**; west 0 + 1.50 + 4.0 + 0 +
      0 + 0.25 = **5.75, POSSIBLE**. Mist was seen, so this is one band short: no hot topic (LIKELY
      only) and no map badge.
    - **Why it fell short** (observations from ONE morning, not a case for retuning):
      1. *The clear spell was brief and before the window.* Cloud overnight was mostly 85–100%, with a
         clearance at 03:00–04:00 (east 59% then 6%) when the air cooled 9.3 → 7.0 °C and the gap
         closed to 0.2 °C; by 05:00 cloud was back to 60–94%. The T−3h window starts at 05:00.
      2. *The cooling term reads after sunrise.* The window ends at the 08:00 event slot, by which the
         air was warming (east 8.4 → 10.1 °C), so cooling scores 0. The real cooling was 01:00–04:00.
         (Brathay's LIKELY also rests on this term, on a tie; any change here moves Brathay.)
      3. *Wet ground misses "rain yesterday".* The term sums 6 h before the event; the rain (east
         ~3 mm, west ~8 mm) fell 01:00–12:00 the previous day.
      4. *The model saw the mist before dawn.* Visibility fell to 2,600 m (east, 04:00) and 2,800 m
         (west, 05:00), but the term reads the event slot only (6,880 m, half weight).
    - **Inversion-relevant:** a shallow surface inversion before dawn (east 04:00: 975 hPa +2.5 °C,
      950 +1.5, 925 +0.4 over the surface; west 05:00: 975 +2.0), gone by the 08:00 slot (975 −1.1)
      while the mist lasted to 09:00. So **reading the profile only at the event slot can miss the
      inversion that made the fog**; Phase 1b should consider the strongest pre-dawn reversal over the
      night-side slots. 975 hPa sat at 415–432 m (not the standard atmosphere's ~320 m), as the review
      predicted. Boundary layer 135–190 m overnight.
    - **Mist follow-ups (a separate, mist-only series; not part of inversion v2, and each must hold
      the Brathay guard):** cooling measured to the pre-dawn minimum rather than to the event slot; a
      wet-ground window long enough for "rain then a clear night"; confirmation from the night-side
      minimum visibility. Decide only with more than one morning; record the next misty morning the
      same way.
- **31 Oct 2026 (a Saturday), Great Langdale: the first confirmed shallow sea, and the first case after
  v2 went live.** Daniel Kay Photography (Facebook, date and place in the post): low cloud lifting off
  the Langdale Pikes seen from Silver How (395 m) after about 45 minutes on top, then a fog sea filling
  Great Langdale seen from Sheep Crag; blue sky with thin high cloud, sun on the fellsides, the Pikes
  clear above it. Time not stated (after sunrise, about 07:08 UTC). This is regime 2 above (shallow
  valley fog, top below about 450 m) seen from the 200–600 m roster's own fells: Side Pike (id 56,
  362 m) and Lingmoor Fell (id 153, 469 m) overlook the same valley.
  - **Data:** `inversion-v2-data/4-langdale-2026-10-31.json` (historical-forecast API, a short-range
    replay, not the forecast production ran the day before). The coordinates are approximate.
  - **What the model shows, Elterwater cell (returned 65 m), 04:00–08:00:** an ELEVATED warm layer
    every hour, base at 975 hPa (463–468 m): 04:00 +1.1, 05:00 +0.8, 06:00 +1.7, **07:00 +2.3**
    (to 900 hPa, about 1,127 m), 08:00 +2.2 (to 925 hPa, 903 m). Surface to 975 hPa falls about
    1.5 °C, so the cold pool is below 975 hPa and its top cannot be placed more finely. At the 08:00
    slot: gap 0.4 °C, 10 m wind 0.6 m/s, low cloud 79%, visibility 5,260 m. Night 21:00–05:00
    overcast (mean total 100%; v2's night measure 88.2%, all of it high cloud and the low-cloud lid;
    mid cloud 0), and the high cloud cleared between 08:00 and 09:00. The viewpoint cells at 08:00:
    Side Pike (returned 246 m) low cloud 98%, visibility 2,920 m; Lingmoor (returned 195 m) low 92%,
    visibility 4,820 m.
  - **v2 by hand, valley floor 65 m assumed** (the production valley floors for these sites are not
    known here): moisture 4 + wind 3 + sea 2 = 9 before caps. Best layer 07:00, strength 2.3, so no
    weak cap; ELEVATED with mid cloud 0, so no night cap; summit wind 7–8 m/s, so no wind cap.
    - Side Pike: 362 m is below the 465 m base, so `inside(6)`; also `in-cloud(6)`. **6.**
    - Lingmoor Fell: 469 m is between the 468 m base and the next level (682 m), so `edge(8)`; then
      `in-cloud(6)`. **6.**
    - v1 (what runs if no valley floor is set): both cells' low cloud is over 80%, so the low-cloud
      veto applies. **6.**
    - So every path gives 6, one below MODERATE: no "Valley inversions" topic and no prompt block.
      **A miss**, if production's forecast looked like this replay.
  - **Why it fell short** (one morning, not yet a case for retuning):
    1. *The in-cloud cap reads the sea as the viewpoint's own cloud.* `viewpointInCloud` reads the
       viewpoint's grid cell, which is mostly valley (returned elevations 195–246 m against summits
       of 362–469 m). Its low cloud and visibility are the fog sea below the summit. This is the v1
       low-cloud veto's failure (§1) reappearing through visibility.
    2. *The lowest level is too coarse for a shallow sea.* 975 hPa is the first level, at about
       465 m, so the base sits there whenever the cold pool lies beneath it, and a 362 m summit
       reads `inside`. The photographer was above the sea at 395 m.
    3. *Not a clear night.* Phase 2's Option B (a clear, calm, moist night) cannot help, because the
       night was overcast with high cloud. Here the warm layer was measured, not inferred.
  - **What production scored** (owner, `slot_atmosphere`, 2026-10-31 SUNRISE, read 2026-11-03; each
    row is the last write for that slot):

    | Site | Elevation | Valley floor (m, lat, lng) | `inversion_score` | `_v1` | `_v2_raw` |
    |---|---|---|---|---|---|
    | Side Pike (56) | 362 | 92, 54.4486, −3.0855 | **8** | null | null |
    | Lingmoor fell (153) | 469 | 92, 54.45, −3.0754 | **6** | null | null |
    | Loughrigg Fell (167) | 335 | 47, 54.4369, −2.9775 | **6** | null | null |
    | Blea Tarn (57) | 190 | none | null (below 200 m, ineligible) | null | null |

    1. *v2 did not compute for any of them on that write*, although all three have a valley floor now
       (`inversion_score_v1` is written only when v2 scored). So these are the v1 scores, and the hand
       v2 replay above was never tested in production. **Cause: timing, not a fault.** Every later
       row for these sites carries a v1 score, from Lingmoor's 31 Oct SUNSET onwards (v1 7, v2 raw
       6), and the backend logged `28/28 valley-floor cells populated` on 2026-11-03. So v2 reached
       these sites between the 31 Oct sunrise slot's last write and the write of its sunset slot, and
       a slot whose event has passed is not rewritten. The 30–31 Oct logs could not be read: the
       backend container was recreated at 06:58 GMT on 3 Nov.
    3. *v2 would likely have made the miss worse.* The hand replay puts Side Pike at 6 under v2,
       against v1's 8 in production, through the `in-cloud` and `inside` caps (reasons 1 and 2
       above). The replay's data is not production's forecast, so this is indicative only.
    2. *Side Pike's v1 8* means production's forecast differed from the replay. v1 caps at 6 when low
       cloud is above 80% at the viewpoint cell, so production must have had 15–80% there, then a
       weak or missing 925 hPa reversal (the 8 ceiling). 8 is MODERATE: enough for the prompt's
       inversion block, not for the hot topic or Coming up's "Valley inversions", which need STRONG
       (9 or more, `InversionHotTopicStrategy.STRONG_SCORE_INCLUSIVE`). **So users were not told.**
       The rating Claude gave that morning was not read here.
- MWIS comparison log: _pending_.
