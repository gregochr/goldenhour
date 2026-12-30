# A morning run for sunsets, and an overnight run for sunrises

**Status:** plan, 2026-12-30, revised the same day after an adversarial review (§9). **M1 is built** (2026-12-30). **M2 is
closed: the production check failed** (§10). **M3 is dropped** (owner, 2026-12-30: no saving of calls that worsens forecasts or hot
topics). Follows `open-meteo-savings-plan.md`.

**The idea.** Split today's overnight run by event, not by day. Overnight rates sunrises. A new morning run, after the
midnight global forecasts arrive, rates sunsets. Ratings move rather than repeat.

## 1. Why

**Trimming days saves little.** One forecast fetch returns seven days whichever we use. In production the evening cycle
(tomorrow only) costs 2,510 to 2,990 weighted calls, against 2,780 to 3,000 for the overnight (every day). Cost follows
places and directions: sunrise and sunset sample different sky.

**A far-days-only overnight run was rejected** on 2026-11-04 (`claude-cost-ledger.md`): its look at tomorrow moves 17 to 19%
of ratings by two stars or more, mostly down. This plan keeps that look, for both events.

**No run uses the midnight global forecast.** Typical arrivals (UTC): 00:00 run at 06:00 to 07:00, 06:00 at 12:00 to
13:00, 12:00 at 18:00 to 19:00, 18:00 at 00:00 to 01:00. Cycle times below assume the solar offsets inferred from
November's logs (about 205 minutes before sunrise, 150 before sunset). **Confirm them first (§7).**

| Cycle | Midwinter, UTC | Newest global run | Midsummer, UTC | Newest global run |
|---|---|---|---|---|
| Overnight | 05:00 | 18:00 | 23:50 the day before | 12:00 |
| Afternoon | 13:15 | 06:00 | 18:20 | 12:00, ECMWF only |
| Evening | 21:00 | 12:00 | 20:00 | 12:00 |

So in midsummer all three cycles lean on the 12:00 run, and from 00:50 to 19:20 UK time nothing refreshes. The Met Office
2 km model refreshes hourly, about 4 h 20 behind, and runs about two days ahead. A check at Durham on 2026-11-03
(`evening-tomorrow-sunset-plan.md` §1) found our cloud matched it value for value, so today's and tomorrow's ratings gain with
every hour of delay, and the global arrivals above matter mostly from T+2.

## 2. The runs

| Cycle | Rates |
|---|---|
| Overnight | sunrises, today to T+3 |
| **Morning, 07:30 UTC** (new) | sunsets, today to T+3 |
| Afternoon | as now: today's sunset, and tomorrow's events where the evening will not re-rate them |
| Evening | tomorrow's sunrise and sunset, as now |

Eligibility by day and stability is the overnight's own (`NightlyEligibilityPolicy`), shared.

**If the morning run is not coming, nothing changes.** The overnight drops sunsets only when the morning job is due later that
UK day, using `DynamicSchedulerService.firesLaterTodayUk`, as the afternoon already does for the evening. Paused or never
resumed, the overnight rates everything. Rollback is pausing one job.

**If the morning run is missed.** Today's machinery does not cover it: the cycle retry arms only for an Open-Meteo pause of 15
minutes or less, and startup catch-up serves only sun-timed jobs. So M2 adds two things:

- a startup catch-up for the morning job, until 11:00 UTC;
- a fallback: when no morning run has submitted today, the afternoon also takes the sunsets from T+1 to T+3, whatever the
  evening will do. Pausing the job after the overnight has already run is covered the same way.

## 3. What it costs

Modelled with the real sampling geometry on 267 made-up places. Good for ranking options, not for totals: allowing for the
repeat fetches since removed, it runs several hundred calls high per cycle. The reviewer re-ran it with clustered places: the
split added 1,130 to 1,290 and the add-on 1,580 to 1,760, so the order held in every case tried.

| Option | Extra calls a day, uniform places |
|---|---|
| Add a morning run for today's sunset only | about 1,850 to 2,000 |
| Split the overnight run | about 1,400 to 1,500 |
| Split, with air quality reused until a newer run (M1 + M2) | about 1,000 to 1,100 |

**This replaces earlier guesses**, including 750 to 850 for M1 + M2, which assumed air quality updates once a day. The split wins: it costs
less than a small add-on and refreshes more.

On the savings plan's best-case figures, M1 and M2 take a winter day from about 7,780 to 8,800, and a summer night-cloud day
to roughly 9,800 to 10,400. **Summer therefore needs the snow job paused (about 870), when there is no snow to miss.**

**Money.** Mostly the same slots are rated. In midsummer the overnight often skips today's sunset as already fresh; the morning
would always rate it. Also new: one more briefing gloss, one more Ask Ready
precompute, one more cache primer. Size them from Operations before building.

## 4. What readers lose

- **Before the morning run lands (about 08:00 UTC):** today's sunset shows last night's 21:00 rating. In midsummer the
  overnight has no newer global forecast than the evening, so little is lost; in winter it is one global run.
- **Tomorrow's sunset** shows its two-days-ahead rating from midnight until the morning run, instead of until the overnight.
  Far ratings run high, mostly for sunrises. Tomorrow's sunset is not rated by the evening until 21:00 that day.
- **Sunsets at T+2 and T+3** move to the morning too, every day: their new ratings, and the stand-downs that remove old stars.
- **If the evening failed or is paused,** today's sunset may show a rating about a day old until the morning.
- **Ask PhotoCast's** overnight answers would probably rest on last night's sunset stars until the morning. Not verified.

## 5. Phases

One PR each, in order.

- **M1. Reuse air quality until a newer run is published. Built 2026-12-30.** Open-Meteo combines CAMS Europe (daily, seen at
  11:36 UTC) and CAMS global (twice daily, seen at 21:56). A cycle reuses a held response only when both sources' metadata was
  just read and neither has published since; any doubt means a fetch. Expected: the evening reuses the afternoon's (about 216
  calls a day), and with M2 the morning reuses the overnight's (about 430). Not measured.
- **M2. The morning cycle, seeded PAUSED.** `CycleType.MORNING`; a job at `0 30 7 * * *` UTC;
  `MorningCandidateCollectionStrategy`
  (sunsets, today to T+3: it must stop there, because a briefing built the same day reaches T+4 and cloud is fetched before the
  policy refuses it); the catch-up and fallback of §2; the overnight's "sunrises only when the morning is due" rule. Every switch
  over `CycleType` and every list of cycles: `ForecastCycleJobs`, `CycleRetry` and `CycleGuardWait` (no morning retry after the
  afternoon is due), `OpenMeteoSource`, `RunDeepType`, `RunClassifier`, `ScheduledFiresLister`, `SchedulerJobCatalogue`, `RunsWeatherCallsService`,
  `ForecastCycleWatchdog` (it treats every job with no solar rule as the evening, with that budget and wording, so it would send
  false alerts), `PaidWork.Kind.FORECAST`, `PipelineOrchestrator`, `RunsTimingService.startsToday`, `RunsCallsService`, and in the frontend `runsCost`,
  `runsDay`, `runsQuery`, `runsTiming`, `runsWeather`, `cycleView`, `startRunOptions`, `schedulerSolar`, `JobNextFires` and a run colour.
  It merges its places into the stability snapshot and gives no failure evidence. The public site says "three times a day" in
  `landing/faq.html`, `index.html` and `guide/getting-started.html`: change it only once the job is live, by the editorial guide.
- **M3. Dropped.** The afternoon would have stopped rating tomorrow's sunrise, saving about 550 to 750 calls a day by removing a
  look at the forecast.

## 6. Traps found in the code

- **The briefing needs both directions.** Each cycle's briefing reads sunrise and sunset horizon cloud, so a one-direction
  cycle leaves it cells to fetch (up to about 140, included in §3).
- **The cached gate works as needed.** Last night's 21:00 result is over 8 hours old at 07:30, against limits of 2 and 3 hours
  for today and tomorrow. A settled T+2 is held for 36 hours, as now.
- **The stability snapshot** is built from the overnight's candidates. A place that only takes sunsets would drop out, count as
  unsettled and make its whole region unsettled, so T+2 would be re-rated daily. Hence the merge in M2.
- **Failure counting.** Sunset-only places keep the afternoon's evidence, so switching one off takes about three days. Accepted.
- **The Runs overnight median** will drop, because the run is smaller. It is not a speed-up.
- **Measurement queries** that read `cycle_type = 'NIGHTLY'` for sunsets stop at the switch date.
- **Midnight UTC.** In midsummer the overnight run starts at 23:50 UTC, so its calls fall across two allowance days.

## 7. Gates before building M2

1. The savings release is live and the Weather calls tab shows three full days.
2. `cost-queries/morning-refresh-value.sql` is run on production. Its rule was set for an add-on run; the split keeps the same
   bar, because a later sunset look has to be worth the calls. It tests
   today's sunset only: add a check of what tomorrow's sunset loses by waiting from the overnight to the morning.
3. The production cycle times are confirmed from the Scheduler.
4. Real cost of one direction is counted from the production place list (count cells only; no weather calls).
5. The day's total after M1 and M2 is under 9,000 in winter. Do not resume the job from late May to early August until a
   night-cloud day has been measured.

## 8. Considered and not chosen

- **Run whenever a global model lands.** Four runs, at about 01:00, 07:00, 13:00 and 19:00 UTC, would move the last sunrise
  look to seven hours before a winter sunrise.
- **Wait for the data instead of a fixed time.** Open-Meteo publishes each model's availability, so the morning run could hold
  until the midnight run lands. Arrivals are regular; add it only if the logs show misses.
- **A fourth full run.** About 2,900 more calls a day.

## 9. Review (2026-12-30)

One read-only reviewer, against the code. What changed: the missed-run fallback and catch-up, the T+4 stop, the watchdog, the
snapshot merge, a fuller §4 and an honest note on the model's accuracy. Checked and sound: the cached gate,
`firesLaterTodayUk` from a run just after midnight and across clock changes, submission order, the pending-row sweep and
the database constraints.

## 10. Production check: not built (owner's run, 2026-12-30)

`cost-queries/morning-refresh-value.sql`, against the rule written before it was run:

| Rule | Needs | Result | Holds |
|---|---|---|---|
| (a) Stars moved by 2 or more, waits of 8 hours or more | at least 10% | 8.0% (19,237 sunsets, 136 days) | no |
| (b) Days on which the later look was closer, horizon low cloud | at least 60% | 45% (130 checked days) | no |
| (c) Extra horizon error, overnight lead over morning lead | at least 3 points | overnight lead: -0.5 winter (26 days), 0.8 summer (46); morning lead: 1 winter day, no summer day | not testable |

- **Low cloud towards the sun does not improve with a later look on the day:** average error 22.4 points at the first look and
  23.0 at the last. So a morning run would mostly move ratings about, not correct them.
- **Mid and high cloud does improve:** 23.1 to 19.5 overall, most in September (36.0 to 26.9). The rule did not test it, and it
  does not reverse the result. It is a reason to keep the afternoon look.
- **The error left over is large at any lead.** Forecast and archive fall on different sides of the 60% low-cloud line for about
  18 to 26% of winter looks with 14 or more days behind them. More runs do not address that; a second weather model might
  (`low-cloud-disagreement-plan.md`, "Descriptive only").
- **Limits.** The archive is itself a model, and neighbouring places share one sky.
