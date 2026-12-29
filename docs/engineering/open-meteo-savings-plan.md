# Open-Meteo: cut repeat fetches, and show the day's count in Operations

**Status:** plan, 2026-12-29, revised the same day after two adversarial reviews (§8). **Owner, 2026-12-29: build every phase, in the order of §7, with S2 design A.** Follows `open-meteo-budget-plan.md` (Phases 1 and 2a, shipped).
**Built, 2026-12-29:** S1 (#2793), then U1, U2, S2, S3 and S4 in one PR. Found in review and fixed there: the astro
fallback could collide with a finishing cycle or leave Ask's night answer unanswered (`AfternoonNightAnswer`), and the
briefing read horizon cloud by position, a day out when a build crossed midnight UTC. No saving is measured yet: read
the Weather calls tab. Aerosols were read by position too; that is fixed (`OpenMeteoResponseParser.extractAtmosphericData` matches by hour).
**Not in scope:** a fourth forecast run (owner, 2026-12-29), and the paid plan.

## 1. Why

Production's own counter (`Open-Meteo today (UTC)`, 15 to 29 December, pasted by the owner) against the free
allowance of 10,000 weighted calls a UTC day:

| Day | Used | Note |
|---|---|---|
| 15 Dec | 9,353 | no restart |
| 18 Dec | 9,711 | no restart |
| 27 Dec | at least 9,374 | no restart; the last line was logged as the 21:30 snow run started or failed |
| 26 Dec | about 9,910 | one restart, two pieces added |
| 19 Dec | about 10,080 | one restart, two pieces added |

No daily-limit refusal was logged in those 14 days. The counter is our estimate, so 10,080 without a refusal is not
proof of slack. The 21:00 cycle and the 21:30 snow run are last in the UTC day, so they are refused first.

| Job | Weighted calls | From |
|---|---|---|
| Overnight cycle | 2,780 to 3,000 | 8 unbroken mornings |
| Afternoon cycle | 2,520 to 2,650 | 5 unbroken |
| Evening cycle | 2,510 to 2,990 | 7 unbroken |
| Astro conditions, 15:30 | about 640 | every day |
| Snow state, 3 a day | about 290 each; about 490 on the first run after a restart | |
| Wildlife comfort, 2 a day | 10 to 30 each | |

Each cycle opens with about 740: 216 grid cells x 2.4 (full forecast) + 216 (air quality). Its last logged step, 263, is
the aurora fetch in S1 (read from the code's logging order, not yet confirmed in the log).

**Two seasonal fetches are not in that sample:**

- **Meteor showers.** On every briefing whose five-day window holds a major shower's peak, `MeteorClarityService` samples
  cloud over every dark-sky place: up to about 216 a build, 650 a day. The next window is the Quadrantids, about
  **30 December to 3 January**. A day like 18 December would reach about 10,350.
- **Noctilucent cloud, 25 May to 10 August.** `NlcClarityService` samples points to the north on every build. A reviewer
  estimates 1,000 to 1,600 a day. These are new points, not a repeat, so nothing below removes them.

**Until S1 ships (owner, no code):** drop the 14:30 snow run for that window (Scheduler, `0 30 6,21 * * *`), and avoid
restarts. That is about 290 to 490 fewer before the 21:00 cycle. The 21:30 snow run is then the one at risk.

## 2. Phase 0: confirm the guesses (owner, no code; blocks nothing)

Read only, on the production host. The log rolls daily, so it reads every file.

```bash
docker exec goldenhour-backend sh -c 'grep -hE "Briefing weather: |Horizon cloud fetch: |Cloud batch prefetch: |Pressure-level cloud prefetch: |Inversion profile prefetch: |Marine wave refresh: |Overhead cloud fetch: |Astro conditions: batch|Open-Meteo today" /app/logs/goldenhour*.log' | sort | tail -150
```

It should show the 263 step coming *after* `Marine wave refresh`, which confirms S1. The extra 220 in some cycles (20, 23,
24 and 28 December) is probably the same fetch for tonight, during an aurora alert. It also sizes S3 and the
pressure-level item in §5.

## 3. Savings, in order of value

### S1. The briefing stops refetching weather for aurora and meteors (about 790 a day, all year)

**Built, 2026-12-29** (not yet released, so no saving has been measured). Beyond the list below: a held cell that lacks the
hour, a variable or the cloud figure is fetched; and the builder's memo now covers only fetched cells, keyed by hour and
places, so it cannot hide a newer build's forecast.

Every briefing build calls `BriefingAuroraSummaryBuilder.buildAuroraTomorrow`, which asks `AuroraWeatherEnricher` for every
dark-sky place, one request each, whatever the aurora activity. Its memo lasts 30 minutes, so no two cycles share it.
The four variables it reads are all in the forecast the same build already holds.

- The build hands its own `locationWeathers` to both, as `SurgeCurveService.refresh` already takes them, looked up by
  `RecentForecastCache.cellKey`. This is better than reading the cache: it also covers the cells the briefing fetched
  itself, and a briefing built outside a cycle.
- Serve aurora **tomorrow** and **tonight** from it. `AuroraWeatherEnricher` has no other caller. Cells the build does not
  hold are fetched as now (four variables, weight 1), but once per cell, not once per place.
- Serve **meteor** clarity from the same forecasts: it needs only low, mid and high cloud over the place.
- **Input change:** places sharing a cell share one temperature, as the briefing already accepts.
- Upper bounds: a dark-sky place that was not in the cycle is still fetched. Tonight saves about 220 a cycle during an
  alert; meteors up to 650 a day in a shower window.

### S2. Astro conditions reuses the afternoon cycle's forecast (up to 640 a day)

`AstroConditionsService.prefetchForecasts` fetches about 267 places x 2.4 at 15:30 UTC, with the same variables and days as
the afternoon cycle. Two designs:

| | A. Run astro at the end of the afternoon cycle | B. Keep 15:30, reuse forecasts up to 3 hours old |
|---|---|---|
| Saves | up to 640, all year | up to 640 from October to about 9 March; about 120 otherwise |
| Weather age | minutes | up to 3 hours |
| Tonight's scores refresh | about 13:30 in winter, 18:30 UTC in midsummer | 15:30 all year |
| Ask's paid night answer | made once | made twice, as now |
| Risk | a failed cycle must not lose astro | simpler |

**Decided: A (owner, 2026-12-29)**, with the 15:30 job kept as a fallback. The fallback must run only when that day's scores are missing, and
in summer it must move to after the cycle, or it would fire first and save nothing. It runs before the cycle's Ask
precompute. A manual "Run now" always fetches fresh.

Both need places grouped by `RecentForecastCache.cellKey` and fanned back out to each place.

### S3. The briefing reuses the cycle's horizon cloud (up to about 500 a day)

`BriefingWeatherLoader.fetchHorizonCloud` fetched 166 cells per build on 28 November. The cycle samples the same distance
on the same bearings minutes earlier. Keep the cycle's cloud cells for 30 minutes, look each point up by
`CloudPointCache.gridKey`, and fetch the misses. A reviewer's offline simulation found almost every point already held.

**Input change:** the reading comes from the cycle's finer cell (0.1 degree, not 0.25), so a briefing verdict can move
slightly. Say so in the changelog.

### S4. Snow heights survive a restart (about 200 a restart)

`SnowStateRefreshJob` holds looked-up heights in memory, so each restart buys them again. Store them with the coordinates
they were read for, in new columns on `locations` written by a scoped update (as `updateGridCell` is). Never in
`elevation_m`, which other calculators read. A moved place is looked up again.

## 4. Weather calls tab (owner's request, 2026-12-29)

A fourth tab in Operations → Runs, beside Day, Cost trends and Timing. Today the count lives in memory, returns to zero
at each restart and is readable only in the log.

### U1. Store the count (backend)

- **Table `open_meteo_usage`**: `usage_date DATE` (UTC), `source VARCHAR(40)`, `weighted_calls NUMERIC(10,1)`, unique on
  both. A JPA entity with `BigDecimal` and a plain string source, so local H2 and production's schema check both hold.
  Kept for ever (about 10 rows a day). Daily-limit time in its own small table or row: the first refusal of the day.
- **Sources:** overnight, afternoon, evening, briefing on its own, admin run, astro, snow, wildlife, aurora, other
  (health probe, adding a place). The outermost wins: everything inside a cycle belongs to the cycle.
- **Two wrap points per cycle.** A cycle's second half runs on another thread. Wrap both `submitPhase` and
  `waitAndBriefPhase`, or each cycle's briefing calls land in "other". Use `ScopedValue`, as the scheduler already does, and test
  with a real executor.
- **Counting rules.** Buffer by UTC date and source, dated when the call is made. Flush by swapping the buffer out, and
  merge it back if the write fails. Today's total is stored plus unflushed. Never hold the counter's lock during a write.
- **Flushing.** Once a minute when there is something to write, and at shutdown (best effort). A private timer in the
  store, not a scheduler row, which would log 1,440 fires a day. **Not** at `logToday()`: astro calls that inside its own
  transaction, and a failed write would lose the night's scores.
- **"Limit reached"** means a daily-limit refusal, recorded where the cool-off sets `DAILY_LIMIT`. Marine and aurora
  refusals must go through the same classifier. Per-minute refusals are not shown.
- **`GET /api/admin/runs/weather-calls?days=14|30|60`** (ADMIN). The server works out every figure. A missing day is null, never
  zero. Typical (median) and busiest use full days only, from the day after the first stored one.

### U2. The tab (frontend)

- **Strip:** Used today · Expected by midnight · Busiest day · Typical day · Limit reached ("Not reached" or "21:07").
  "Expected" is used so far plus the usual cost of what has still to run. "Left today" is wrong before 21:00: most of it is
  already spoken for.
- **Chart:** daily bars with a line at 10,000, in five groups (three cycles; night, snow and wildlife; other). Today and
  the first day are drawn as partial.
- **Table:** every job, calls a day and share.
- **Copy:** "Our estimate. The day resets at midnight GMT (1am in British Summer Time)." Above 10,000 with no refusal it
  says so. Bars do not open the Day view, which uses UK days.
- **Where it plugs in.** An unknown view falls through to Timing, so all of these need the new view: `RUNS_VIEWS`,
  `RunsViewTabs`, `RunsViewBody`, `useRunsViews` (refresh, range), `runsViewFacts` (updated time). Test the body, Refresh and
  "Updated".
- **Reuse.** Move `StatStrip` out of `RunsTimingView` into its own file. Write a small chart; do not generalise the spend chart.
- Check four tabs fit at 375px. UI review cadence applies.

## 5. Considered and held

- **Fetch far cloud and pressure levels together.** Each far point is fetched twice; one request would cost 1.1 instead of
  2. Possibly several hundred a day, sized by Phase 0. Held: they are apart on purpose, so a pressure-level refusal cannot
  damage the cloud a rating uses.
- **The afternoon cycle's cloud for tomorrow.** It samples tomorrow's slots, then leaves rated ones to 21:00. Not pure
  waste: the check comes after triage, so a slot the weather has ruled out loses its stale stars in the afternoon.
- **Marine less often.** Wave models update every 6 to 12 hours and the cycles are about 8 apart, so each fetch usually
  sees new data.
- **Snow twice a day for good.** Saves about 290. The quickest emergency lever.

## 6. What it adds up to (upper bounds)

| | 18 December | After S1 to S3 |
|---|---|---|
| Ordinary winter day | 9,711 | about 7,780 |
| Winter shower day | about 10,350 | about 7,780 |
| Summer night-cloud season | unmeasured; perhaps 10,700 to 11,300 | about 8,800 to 9,400 with S2 design A |

## 7. Order

**Owner, 2026-12-29: S1 merges alone, then the other five phases in one combined PR** (each phase its own reviewed
commit on the combined branch). Combined order: **U1, U2, S2, S3, S4**. S1 goes first because it is the largest, and the next shower window is days away.
U1 follows so the tab measures the rest. Each phase follows `CLAUDE.md`'s build and review steps, updates its `reference/` doc and adds a
changelog entry.

**After the savings:** a small morning refresh of today's sunset is being tested against stored forecasts first
(`cost-queries/morning-refresh-value.sql`, which holds the decision rule). Not approved to build.

## 8. Reviews (2026-12-29)

Two read-only reviewers, one on the savings and one on the tab. What changed: S1 is new and was the largest repeat fetch, missed
by the first draft; S3 no longer waits for Phase 0; the shower and night-cloud seasons were missing; S2 gained design A;
the tab's attribution, flush and refusal rules were unsafe or undefined.
Checked again in the code afterwards: S1's aurora fetch and the meteor window. The reviewers' estimates (night cloud,
the simulation, the 220 step) are not independently confirmed.
