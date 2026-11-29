# Open-Meteo daily allowance: stop the double fetch, keep a reserve for the briefing

Status: plan, 2026-11-28. Two phases, one PR each. Built by Sonnet per CLAUDE.md's owner rule.

## What happened (production, 2026-11-28, UTC)

At 21:14:24 Open-Meteo answered the evening briefing's weather chunk 10 of 11 with
`429 {"reason":"Daily API request limit exceeded. Please try again tomorrow."}`. The client started the
daily cool-off (until 00:00 UTC, `open-meteo-cool-off-plan.md`), so:

- **Daily briefing 21:13:** 180 of 209 grid cells fetched, 231 of 263 locations, 32 failed; the horizon
  cloud fetch got 0 of 166 cells.
- **Snow state 21:30:** skipped without a request (198 height lookups, 83 points = 281 "errored", 0 s).

Nothing crashed and the cool-off behaved as designed. The cause is that production now uses almost
all of the free tier's 10,000 weighted calls a day.

## Where the allowance goes (production log, 2026-11-28)

Open-Meteo bills each coordinate in a request as one call, multiplied by
`max(1, variables / 10) × max(1, days / 14)`. `FORECAST_PARAMS` has 24 variables, so a full forecast
costs 2.4 per coordinate; `CLOUD_ONLY_PARAMS` (3) costs 1.

| Fetch | Coordinates today | Weight | ≈ Calls |
|---|---|---|---|
| Cycle cloud samples + briefing horizon cloud (`fetchCloudOnlyBatch`) | 3,963 | 1 | 3,960 |
| Full forecast, 6 × 209 cells (`fetchForecastBriefingBatch`: 3 cycle prefetches + 3 briefings) | 1,225 | 2.4 | 2,940 |
| Full forecast 03:30 and 15:31 (`fetchForecastBatch`, probably astro conditions) | 548 | 2.4 | 1,315 |
| Snow state, 2 runs | 562 | 1 | 562 |
| **Logged** | | | **~8,780** |

Not in those log lines: air quality (11 chunks per cycle), inversion profile (22 variables), pressure-level
cloud, marine, wildlife comfort, snow elevation lookups, and the cloud verification backfill on the
**archive** API (~2,100 calls a day, `cloud-verification-quota-plan.md`, if the archive shares the allowance;
Phase 0 settles that).

**The double fetch.** Every cycle runs `BatchWeatherPrefetcher.prefetchBatchWeather`, which calls
`fetchForecastBriefingBatch` for one coordinate per grid cell (209 cells at 04:31, 13:18, 21:00). About ten
minutes later the cycle's BRIEFING phase runs `BriefingWeatherLoader.fetchWeatherSequential`, which calls
the **same method with the same variables** for the **same 209 cells** (04:42, 13:27, 21:13). That is
3 × 209 × 2.4 ≈ **1,500 calls a day spent fetching the same forecast twice.**

## Phase 0 — measure the archive's share (owner, no code)

Run on the production host and paste the output into this doc (§Phase 0 result):

```bash
docker exec goldenhour-backend grep -E "\[CLOUD VERIFY\].*(complete|exhausted)|archive chunk failed" /app/logs/goldenhour.log | grep "^2026-11-2[78]"
```

If the archive's "Daily API request limit" refusals arrive at the same time as the forecast API's, they
share one allowance and Phase 2 counts archive calls too. If not (or if the backfill spent nothing on
2026-11-28), Phase 2 counts only the forecast-family APIs.

### Phase 0 result (production log, 2026-11-28)

The archive backfill ran its daily catch-up at 00:20–00:27 UTC (`verified=1909 batches=20`), then 82 at
01:20 and 16 at 02:20: about **2,000 verifications** (an upper bound on archive calls, since points are
deduplicated) in the first half-hour of the UTC day. It hit only a *minutely* 429 and read timeouts, never
the daily limit, so the log cannot show whether the archive shares the forecast APIs' allowance.

~~Decision: count archive calls.~~ **Reversed by the Phase 2 review:** the daily limit fell at 21:14 with
~8,640 forecast-family calls logged and ~1,360 left for the unlogged ones (air quality, inversion,
pressure-level, aurora); the archive's ~2,100 would not fit too. The archive most likely has its own
allowance, so Phase 2 does not count it.

## Phase 1 — the briefing reuses the cycle's forecast (PR 1)

**Saves ~1,500 calls a day. Changes no rating input**: the briefing receives the identical response
object the cycle fetched, with the same variables, at most ~15 minutes old.

### Changes

1. **New `service/RecentForecastCache`** (`@Component`, Caffeine, as `AuthAttemptLimiter` does):
   - `expireAfterWrite(Duration.ofMinutes(30))`, `maximumSize(2_000)`, a `Ticker` injectable for tests
     (package-private constructor), the public one uses `Ticker.systemTicker()`.
   - `static String cellKey(LocationEntity loc)`: `"cell:" + loc.gridCellKey()` when `loc.hasGridCell()`,
     else `"coord:" + OpenMeteoService.coordKey(loc.getLat(), loc.getLon())`. This is the one definition
     of the key; both callers use it.
   - `void put(String cellKey, OpenMeteoForecastResponse response)` (ignores `null`);
     `Optional<OpenMeteoForecastResponse> get(String cellKey)`.
   - Javadoc: why 30 minutes (the cycle's batch wait is ≤ 15 min, the evening refresh's was 13; a briefing
     built outside a cycle within 30 minutes of one also reuses, which is the same freshness the cycle
     itself scores with); responses are **shared, read-only**; the cache is in memory, so a restart only
     costs one extra fetch.
2. **`BatchWeatherPrefetcher.prefetchBatchWeather`**: build its group key with
   `RecentForecastCache.cellKey(loc)` (the existing `"cell:"`/`"coord:"` strings are the same format; keep
   behaviour identical) and, after the fetch, `put` each group's `forecastResponse()` under its group key.
   Write only; the cycle never reads the cache.
3. **`BriefingWeatherLoader.fetchWeatherSequential`**:
   - Group by `RecentForecastCache.cellKey(loc)` instead of `gridCellKey()` / `"ungrouped-" + id`.
     (Cell-less locations at identical coordinates now share one fetch; Open-Meteo returns the same data
     for them.)
   - For each group: a cache hit supplies the forecast; misses are collected and fetched in **one**
     `fetchForecastBriefingBatch` call, in group order, as today. No misses → no Open-Meteo call.
   - Fresh responses are **not** written to the cache (one direction only: cycle → briefing).
   - `captureGridCoordinates` runs for reused responses exactly as for fetched ones.
   - Log: `Briefing weather: {} of {} grid cells reused from the cycle's fetch, {} fetched`.
4. **Honest call logging** in the same method (the 21:13 run logged `200, succeeded=true` with 29 cells
   missing): only when something was fetched, log one row with `requestUrl`
   `briefing-forecast-batch(<misses>)`, status `200` when any response came back, `succeeded` true only
   when **every** requested cell came back, and `errorMessage` `"<k> of <n> cells not fetched"` otherwise.
   The thrown-exception path is unchanged. When everything was reused, log no row.

### Must verify while building (stop and report if false)

- Nothing downstream of either caller mutates an `OpenMeteoForecastResponse` or its `Hourly` lists
  (grep for setters on the response and on `getHourly()` results in `service/**`). A shared response that
  is mutated would leak between the cycle and the briefing.
- `fetchForecastBriefingBatch` sends the same query (variables, `forecast_days`, timezone, units) for both
  callers. It is the same method, so this should be true by construction.

### Tests (`docs/engineering/test-improvement-standards.md`; pin every stub argument, no bare `any()`)

- `RecentForecastCacheTest`: put/get; `null` ignored; expiry with a fake `Ticker` at 30 min (29:59 hit,
  30:00 miss); `cellKey` for a grid-cell location and a cell-less one.
- `BatchWeatherPrefetcherTest`: after a prefetch, each group's response is in the cache under its key; a
  group whose fetch returned `null` puts nothing.
- `BriefingWeatherLoaderTest`:
  - all cells cached → `fetchForecastBriefingBatch` never called, no API-call row, every location gets its
    group's response;
  - some cached → the client is called with exactly the missing coordinates, in group order, and results
    map back to the right locations;
  - nothing cached → identical to today;
  - partial fetch (one `null` response) → logged with `succeeded=false` and the error text;
  - two cell-less locations at the same coordinates → one coordinate requested.
- Existing tests that assert the old `"ungrouped-"` grouping are updated, not deleted.

### Review amendments (2026-11-28; these override the text above)

1. **The saving is an upper bound.** The cycle's candidates are a filtered subset
   (`ForecastTaskCollector:266,283`; `BriefingCandidateCollector`: travel days, fresh-evaluation skip except
   Evening, Intraday's narrower dates), so reuse covers only the cells the cycle prefetched: up to ~1,500 a
   day (2026-11-28's 1,225 coordinates over 6 runs shows some were already partial). Misses fall back to a
   fetch, so nothing regresses. The log line reports the reused count.
2. **Declared input change, not "identical".** Within a `cell:` group the cycle fetches at its first
   candidate's coordinates, the briefing at its first location's; with no `elevation` parameter Open-Meteo
   downscales temperature by each point's elevation (`BatchWeatherPrefetcher:85-87`), so briefing
   temperature/apparent temperature can shift slightly, and the data is ~10–15 minutes older. Accepted; say
   so in the Javadoc and changelog.
3. **Wiring.** `BatchWeatherPrefetcher` is not a bean: `ForecastTaskCollector`'s constructor builds it
   (`ForecastTaskCollector:199-200`). Inject `RecentForecastCache` into `ForecastTaskCollector` and pass it
   on. Update every test constructing it (`ForecastTaskCollectorTest`, `…MutationGapsTest`,
   `…EveningDeferralTest`, `…HorizonBasisTest`, `…ForceEvalTest`, `CollectForecastTasksCachedGateTest`,
   `…RegionFilteredReadingsTest`) and `BriefingWeatherLoader`'s (`BriefingWeatherLoaderTest`,
   `BriefingServiceTest`) with a real, empty cache.
4. **Logging when nothing came back and nothing threw** (the cool-off path returns all nulls,
   `OpenMeteoClient:676-678`): status `null`, `succeeded=false`, `"<n> of <n> cells not fetched"`.
5. **Memory:** `maximumSize(500)` (distinct cells plus cell-less locations), not 2,000: each response holds
   24 variables × 168 boxed hourly values, ~15–25 MB for 209 cells.
6. **Read-only:** no `src/main` code mutates `OpenMeteoForecastResponse` or its `Hourly` today, but both
   carry `@Setter`. State the read-only contract in `RecentForecastCache`'s Javadoc.
7. Out of scope: `WildlifeComfortRefreshJob:164` could also read the cache when it falls inside a cycle's
   window; it does not today (05:30/17:30 vs cycles at ~04:30/13:17/21:00).

### Docs and changelog

- `docs/engineering/reference/pipeline.md`: where it describes the briefing's weather fetch, add the reuse
  and the 30-minute window.
- `changelog.d/20261128-briefing-reuses-cycle-forecast.md`, `### Changed — The briefing reuses the cycle's
  weather instead of fetching it again`.

## Phase 2 — measure every call, then decide on a reserve (PR 2, after PR 1 merges)

**Rewritten after the 2026-11-28 adversarial review.** The first draft (a time-aware reserve that refuses
snow, wildlife and the archive backfill) did not survive it:

- **It would not have saved 2026-11-28.** Before Phase 1 the day reached ≈6,600 by 14:30, so the 14:30
  snow check (6,600 + 281 + one 2,500 cycle reserve = 9,381) would have been *allowed*. The draft also
  ignored the ungated 15:30 astro fire (~660) and under-reserved the evening cycle (~3,000 before Phase 1).
- **After Phase 1 it almost never fires** (≈8,650 a day including unlogged calls).
- **The archive probably has its own allowance.** The limit fell at 21:14 with ~8,640 forecast-family
  calls logged; adding the archive's ~2,100 would not fit under 10,000. Counting it would refuse every snow
  and wildlife run every day, silently. **This reverses the Phase 0 decision: archive calls are not counted.**
- **It could not count what it needs to.** Calls leave through paths outside `OpenMeteoClient`'s batch
  loops: `AuroraWeatherEnricher:55-68` (its own `RestClient`, one request per location, and it ignores the
  cool-off), `LocationEnrichmentService` elevation lookups (snow's 198 height lookups,
  `lookupSurfaceHeights`, `valleyFloorCandidates`), `fetchGridCell`, `MarineClient:83,88`, and the single
  `fetchForecast` / `fetchAirQuality`.
- **A refusal would still look like a failure.** The Runs Day view reads `job_run`, and `RunDeepStatus` has no
  SKIPPED; gating after `startRun` shows FAILED / "N requests errored" exactly as at 21:30.

So Phase 2 is split. **2a is built now; 2b only if 2a's numbers show a need.**

### Phase 2a — count every Open-Meteo forecast-family call, and respect the cool-off everywhere (PR 2)

1. **`service/OpenMeteoUsage`** (`@Component`, injected `Clock`, no other dependencies): weighted calls
   for the current **UTC** date (explicitly `LocalDate.now(clock.withZone(UTC))`, *not* `ForecastHorizon`:
   Open-Meteo resets at 00:00 UTC, and in BST the UK date differs for an hour; say so in the Javadoc).
   `record(int coords, int variables, int days)` adds `coords × max(1, variables/10 × max(1, days/14))`
   (the existing `snowStatePointCost` form, which it replaces); `used()`. Rollover and add are atomic
   (`synchronized`, or an `AtomicReference` of `(date, tenths)`); no bare `DoubleAdder`.
2. **Record at the choke points, once per HTTP request actually sent** (after `requireNoCoolOff`):
   `OpenMeteoClient.fetchForecastChunk` (`~:1161`, which also catches the in-method and `@Retry` retries),
   `fetchAirQualityChunk` (`~:1029`), `fetchForecast`, `fetchAirQuality`, `fetchGridCell`; the elevation calls
   in `LocationEnrichmentService`; `MarineClient`; `AuroraWeatherEnricher`. Days = `forecast_days`
   (default 7) + `past_days`.
3. **`AuroraWeatherEnricher` respects the client-wide cool-off** (it bypasses it today): while
   `OpenMeteoClient.isCoolingOff()`, it sends nothing and returns its existing "no weather" result.
4. **One INFO line at the end of each Open-Meteo-using job and each cycle phase that fetches**:
   `Open-Meteo today (UTC): ~<used> of 10,000 weighted calls`. That gives the owner real per-day numbers
   instead of this plan's estimates.

Tests: `OpenMeteoUsageTest` (weights: 24 vars × 7 days → 2.4, 6 vars × 14 days → 1, 22 vars × 8 days → 2.2,
3 vars → 1; UTC rollover with a fixed `Clock` at 23:59:59 / 00:00:00 UTC, including a BST date where the UK
date differs; concurrent adds across a rollover); each choke point records once per request sent and not for
a request skipped by the cool-off; a retried chunk records twice; the aurora enricher sends nothing while
cooling off. Docs: `reference/pipeline.md` (usage line, aurora cool-off), `reference/aurora.md`. Changelog
entry.

### Phase 2b — a reserve, only if 2a shows days above ~9,000 (not scheduled)

If a week of 2a's lines shows the day still nearing 10,000 after Phase 1, the reserve must, per the review:
reserve for **every** non-low-priority fire still due before 00:00 UTC, each at its own measured cost (from
2a's lines), treating a cycle as due until its fire time + 30 minutes; split `OpenMeteoReserve`
(`SchedulerJobConfigRepository` + `DynamicSchedulerService.firesBetween` + `OpenMeteoUsage`) from the counter;
gate **before** `startRun` and report through `SchedulerFireOutcome` (visible on the Scheduler screen; showing
it on the Runs Day view needs a new status and a frontend change, an owner call); state whether manual runs
bypass it. The cheaper alternative to weigh first is moving a low-priority run (for example the 21:30 snow
run) away from the evening cycle.

## Owner decisions

1. **Whether to build Phase 2b** (the reserve), decided from a week of Phase 2a's usage lines after Phase 1
   ships. If built: which jobs are low priority (proposed: snow state, wildlife comfort), and whether a
   refusal should show on the Runs Day view (needs a new status and a frontend change).
2. **Paid plan.** Not needed while the owner is the only user (non-commercial terms). Revisit before paying
   users; every new location adds ~30 weighted calls a day.

## Out of scope

- Trimming the cycle's cloud sampling (the largest item, ~4,000 a day): it is a rating input, so any cut
  needs its own measured plan.
- An Operations panel for the day's Open-Meteo use.
