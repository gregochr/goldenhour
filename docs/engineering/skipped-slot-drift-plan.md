# Skipped-slot drift — what the afternoon run saw and then threw away

**Status:** plan, 2026-12-17. Phase 1 is a small capture change (one migration, no Claude spend, no change to
what readers see). Phase 2 is a pre-registered measurement run by the owner. Phase 3 is named only: it gets its
own reviewed plan, and only if Phase 2 says so.

**Owner rule:** changes only on proof. Nothing here changes a rating, a stand-down or the prompt until Phase 2's
verdict says it should.

---

## 1. Trigger: Hadrian's Wall, 18 Dec 2026 sunset (seen 17 Dec afternoon)

On 17 Dec the map put **Housesteads Fort 4★, the #2 pick** for Friday's sunset. Beside it were Hotbank Crags,
Peel Crags and Cawfields, all stood down for low cloud. The owner asked why. It is the third time Hadrian's Wall
neighbours have disagreed. The first, Caw Gap on 2026-10-16, led to `same-cell-rating-spread-plan.md` and the
neighbour guard.

The `forecast_evaluation` rows for that slot (T+1):

| Place | 05:01 run (cone, far) | 13:14 run |
|---|---|---|
| Housesteads Fort (55.011, -2.328) | 4★ (38, 50) | no row |
| Hotbank Crags (54.992, -2.356) | 4★ (33, 50) | HIGH_CLOUD, cone 71 |
| Peel Crags (54.992, -2.356) | 4★ (33, 50) | HIGH_CLOUD, cone 71 |
| Cawfields (54.995, -2.389) | 4★ (33, 50) | HIGH_CLOUD, cone 71 |
| Caw Gap (54.997, -2.424) | 3★ (37, 79) | no row |
| Walltown Crags (54.989, -2.509) | 3★ (38, 26) | no row |

`forecast_run_disposition` for the same cycle (13:16):

| Place | Disposition | Detail |
|---|---|---|
| Hotbank, Peel, Cawfields | `SKIPPED_TRIAGED` | Solar horizon low cloud 71% — sun blocked |
| Housesteads, Caw Gap, Walltown | `SKIPPED_NO_REFRESH_NEEDED` | tonight's evening refresh re-rates it |

Steel Rigg & Winshield Crags and Cuddy's Crags matched neither query, so their stored names differ. They are
not in this record.

## 2. What the code does

The session's first guess was that a skipped place misses the stand-down check. That guess was **wrong**, and the
code shows why:

- **Order of the intraday pass.** For every candidate, `ScheduledBatchCollector.collect` fetches weather and the
  cloud points, then classifies stability. `ScheduledBatchPass.placeTriaged` then runs triage, then
  `skipIfTriaged`, then `admit` (the `IntradayEligibilityPolicy` SETTLED skip), then `deferToEvening`, then lane
  admission. **Every skipped place was fetched and triaged with fresh weather.** A skip saves only the Claude call.
- **Housesteads, Caw Gap and Walltown passed triage at 13:16.** Their own fresh cone was at or under the 60% line
  (`WeatherTriageEvaluator`, `NEAR_TERM_CLOUD_THRESHOLD`). Then `deferToEvening` set them aside. It does that
  for a T+1 slot that already holds a live rating when the evening refresh (about 21:00) is due, at any stability.
- **Why the 4★ kept serving.** A deferral writes no `forecast_evaluation` row, so the 05:01 `cached_evaluation`
  4★ wins `EvaluationViewService.cachedWins` until the evening refresh. Retraction covers `SKIPPED_STABILITY`, not
  `SKIPPED_NO_REFRESH_NEEDED` (`ratings-stores.md`), and nothing at serve time checks a rating's age.
- **The neighbour guard cannot see it.** A stood-down neighbour has no `skyRating`, so it is not a witness
  (`NeighbourOutlierGuard`).
- **Two places about 2.5 km apart triage differently because each samples its own cone.** The cone points are
  offset from each place's own coordinates, so two nearby cones can straddle the edge of a deck. The points are
  deduplicated by Open-Meteo grid cell, at about 2 km.

## 3. The gap

**The fresh readings of a slot that passed triage and was then skipped are never stored.** Triage reads
`solarLowCloudPercent` and throws it away. `slot_atmosphere` keeps no cloud columns, and the evening run
overwrites it. So it is unknowable which of these happened for Housesteads at 13:16:

- **(a)** its cone was well under 60, and the 4★ was a fair holding rating until the evening refresh; or
- **(b)** its cone had climbed to, say, 58: under the line, but 20 points cloudier than the 38 Claude rated at
  05:01. Readers then saw for eight hours a rating Claude made on a sky that no longer exists.

Whether (b) happens often is the whole question. It decides whether Phase 3 (re-rate on drift) is worth paying
for.

## 4. Phase 1: capture (one PR)

Store the triage inputs on the disposition row, for every candidate that was triaged:

- Migration (next free number; read it from the tree): add nullable `solar_low_cloud SMALLINT`,
  `far_solar_low_cloud SMALLINT` and `low_cloud SMALLINT` to `forecast_run_disposition`. These are the cone, far
  and observer low cloud exactly as triage read them, rounded as `forecast_evaluation` stores them. They are
  nullable because older rows, untriaged dispositions (collection errors, CACHED) and slots without directional
  data carry none. Write it for Postgres, and prove it in CI's Testcontainers job.
- `CandidateDisposition` gains the three nullable fields. `ScheduledBatchPass` fills them from the candidate's
  augmented `AtmosphericData` (`directionalCloud()` and the observer low cloud) at every disposition it records
  **after** triage: `SKIPPED_TRIAGED`, the SETTLED skip, `deferToEvening` and the submitted path. The overnight
  and evening passes share the class, so they fill them too. A disposition made before triage leaves them null.
- `ForecastRunDispositionEntity` maps them `updatable = false`. Nothing reads them in `src/main`: they are for
  measurement only, with no API field and no UI.
- Retention stays at 30 days (`ForecastDispositionService`). Phase 2 runs inside that window, or the owner exports
  first.
- Tests:
  - A `ScheduledBatchPass` test per disposition kind, asserting the three values, or nulls for a
    pre-triage disposition.
  - An entity round-trip.
  - A Testcontainers migration test.
- Cost: no Claude calls, and no extra Open-Meteo calls (the values are already in memory). One row was already
  written per candidate per cycle; it is now three small columns wider.
- What readers see: unchanged.

## 5. Phase 2: measurement (pre-registered; the owner runs it after about 21 days of Phase 1 data)

**Population.** The sky slots (`premise.is_sky_location`, SUNRISE and SUNSET) with a `SKIPPED_NO_REFRESH_NEEDED`
disposition (either detail, SETTLED or evening deferral) carrying a non-null fresh cone, where the rating then
being served is 3★ or more. "Served" means the latest `forecast_evaluation` row with a rating whose
`forecast_run_at` is before the disposition's `created_at`, and no later triage row for the slot.

**Drift.** `drift = fresh cone − cone of the served rating's row`, in points, signed. A slot **drifted** if
`drift ≥ 20`: cloudier by at least 20 points. That is the same 20-point bar `late-downgrade-plan.md` uses for a
rise.

**Outcome.** For each skipped slot, the next run that wrote a row for that slot, usually the evening refresh:
**downgraded** if it stood the slot down on low cloud or rated it at least 1★ lower than the served rating.

**Numbers reported:**
1. `p_drift` = drifted / population, with a Wilson interval and a 5-day date-block bootstrap interval
   (`scripts/far-cloud-p1/stats.py`, 2000 draws, seed 20261217).
2. `p_down|drift` and `p_down|steady`: the downgrade share among drifted and among non-drifted slots, and their
   difference `Δ`, with block-bootstrap intervals.
3. Exposure: for drifted slots, the hours between the skip and the next row (how long the stale rating served).
4. The neighbour split, descriptive only: skipped 3★+ slots with a `SKIPPED_TRIAGED` low-cloud neighbour within
   5 km in the same cycle.

**Gates.** At least 150 population slots on at least 10 dates. Below that the verdict is INCONCLUSIVE (counts).

**Verdict (tried in order, strict bounds):**
1. INCONCLUSIVE (counts): a gate is not met.
2. **DRIFT MATTERS:** `p_drift`'s block lower bound is above 5%, **and** `Δ`'s block lower bound is above 0
   (drifted slots really are downgraded more often by the next run).
3. **RARE:** `p_drift`'s block upper bound is at or below 5%.
4. **DRIFT HARMLESS:** `Δ`'s block upper bound is at or below 0.
5. INCONCLUSIVE otherwise.

**Sensitivities (printed, never deciding):**
- drift bar 15 and 30;
- SETTLED skips only, and evening deferrals only;
- without 2026-12-18;
- sunsets only.

**Splits (descriptive):** month, region, lead (T+0 / T+1).

**Script.** `scripts/far-cloud-p1/drift.py`, stdlib only, reusing `stats.py` and `premise.py`. Inputs:
- `export_forecasts.sql`;
- a new read-only `export_dispositions.sql` (every `forecast_run_disposition` row with the three new columns);
- the same `--out` confinement as `latedown.py`.

The script refuses to print a verdict before 2026-12-18 + 21 days of Phase 1 data. It is built and reviewed
before any of that data exists.

## 6. What each verdict leads to

- **RARE or DRIFT HARMLESS:** recorded here. Nothing changes. The afternoon skips stay as they are.
- **INCONCLUSIVE:** recorded here. It may be rerun once more, with double the data, and no other change.
- **DRIFT MATTERS:** a separate reviewed plan for Phase 3. It must state the extra Claude calls from Phase 2's
  `p_drift` × the skipped volume (about 65 skips a day, `intraday-settled-refresh-plan.md` §5) before anything is
  built.

## 7. Phase 3 (named, not planned)

A drift trigger in `ScheduledBatchPass`: a slot that would be skipped (SETTLED or evening deferral) is sent to
Claude instead when its fresh cone has risen by at least the bar since the served rating's run. It spends only
where the inputs actually moved. A cheaper alternative, to weigh in that plan, is to hold a drifted slot's rating
back from picks until the evening refresh, as the neighbour guard does, with no Claude call. Neither is decided
here.

## 8. What this plan does not do

- It does not change triage, the 60% line or the prompt.
- It does not make a stand-down a neighbour-guard witness. That would treat the symptom on Hadrian's Wall and
  miss a drifted place with no stood-down neighbour.
- It does not shorten the evening deferral, add a serve-time age rule or touch the SETTLED policy.

## 9. Review record

(Filled in after adversarial review.)
