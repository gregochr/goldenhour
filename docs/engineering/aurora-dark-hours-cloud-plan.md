# Aurora: judge cloud over tonight's dark hours

Status: **Phase 1 built (2026-12-31); approved by the owner the same day. Phase 2 (the paid refresh) approved the same day, once its costs were measured, and built 2026-12-31.** One PR each.
Reviewed once against the code (2026-12-31); this is the corrected version.

## The defect

`WeatherTriageService.triage` reads cloud for the current hour and the next 6, whenever it runs. It is never told
which night it is judging. The figure decides which places are stood down as 1 star and is the `cloud=` number Claude
scores the rest from.

- **A daytime heads-up reads daytime cloud.** The poller scores tonight as soon as NOAA's forecast reaches MODERATE,
  at any hour. On 2026-10-30 that was 06:00 (`aurora-restart-restore-plan.md`), so it read about 06:00 to 12:00 UTC.
- **The figure then stands.** `AuroraStateCache.evaluate` answers SUPPRESS while the level holds, so nothing scores
  again until the alert escalates, or clears and returns. An alert that never clears carries its scores into the next night.
- **A manual run has the first fault too.** `AuroraForecastRunService.triageFor` uses the same triage for the current
  night. `aurora-night-selection.md` records it as open.

Reported 2026-12-31: the astro and aurora maps looked like opposites for the same night. Astro
(`AstroConditionsService`) averages cloud from nautical dusk to dawn. This is a likely cause, not a proven one: the time
and cloud figures of that night's aurora scoring have not been read from production.

## What stays the same

Looking north (50, 100 and 150 km), adding the cloud layers, the 75% overcast line, the Bortle limits, the prompt and
its bands, the model, and the Kp rules. The two maps will still differ, for two reasons:
- cloud to the north can differ from cloud overhead;
- aurora **adds** the three cloud layers (capped at 100) where astro takes the **largest**. Three layers of 30% read as 90%
  for aurora and 30% for astro, so they can disagree under the same sky.

## Phase 1: read the right hours

**Rule.** Triage is given the period to judge.

| Caller | Period |
|---|---|
| Forecast alert (`FORECAST_LOOKAHEAD`), by day or night | the later of now and dusk, to dawn |
| Manual run, current night | the same |
| Real-time alert (`REALTIME`: conditions now beat the forecast) | now to 6 hours ahead, cut off at dawn |
| Scheduled aurora batch (seeded PAUSED) and its result handler | the later of now and dusk, to dawn |
| Manual run, later nights | unchanged: the assumed 50% |

**Hours.** Before dusk: the whole hours from dusk (inclusive) to dawn (exclusive), as astro does. During the night: the
running hour as well. If that leaves none (a very short night), the hour containing the start.

**Code.**
1. `WeatherTriageService.triage(candidates, from, to)` replaces `triage(candidates)`. The old method goes, so no caller can
   keep the old window by accident. It no longer reads a clock.
2. `AuroraNotifyScorer.scoreAndCache` is given tonight's window for every trigger, separately from the window the prompt
   prints. The prompt must still get `null` for a real-time alert.
3. The batch and `AuroraResultHandler` have no window today. Give them one from a small component built on
   `SolarService.nauticalDuskUtc` and `nauticalDawnUtc`, which astro already uses. Move `AuroraPollingJob`'s and
   `AuroraForecastRunService`'s copies of the rule onto it. It depends only on solar code, so it makes no bean cycle.
   `AuroraNightRuleAgreementTest` stays green.
   ⚠️ The paused batch keeps one fault: submitted at 03:30, its result can arrive after dawn and be triaged for the next
   night. Carry the submitted window through before anyone un-pauses it; record that in `reference/aurora.md`.
4. Correct the Javadoc in `WeatherTriageService` and `AuroraForecastRunService.triageFor`, close the open note in
   `aurora-night-selection.md`, and update `reference/aurora.md`.

**Effects to expect.**
- A place passes triage if **any** hour is clear. A December night has about 13 such hours, not 7, so fewer places are
  stood down and more go to Claude. A place clear for one hour in 13 still carries a high average and loses up to 1.5 stars.
- That adds some Claude output per scoring. Three scorings on 2026-10-30 cost £0.31 to £0.38 with 220 candidates, but
  that count includes stood-down places that never reached Claude, so this is an observed cost and **not** a ceiling. A
  STRONG alert also takes in more places (Bortle 5, not 4).
- No extra Open-Meteo requests: each reply already holds 7 days of hours.
- `cloudPercent` also feeds the briefing's aurora region summary, which will change with it.

**Tests** (fixed instants, every stub argument pinned).
- 06:00 and 13:35 for a night with dusk at 17:07: only hours 18:00 onwards are read. Daytime overcast with a clear night
  passes; daytime clear with an overcast night is stood down. Both must fail on today's code.
- 23:20: the 23:00 hour to dawn. Hours already past do not count.
- Real-time at 02:00 stops at dawn. Midsummer still reads at least one hour. Dusk exactly on the hour is included, dawn is not.
- Each caller passes its period; a real-time prompt still has no dark-window line.

## Phase 2: refresh once before dark (built 2026-12-31)

Phase 1 alone still leaves a 06:00 scoring using a 06:00 forecast all night. Phase 2 re-reads the cloud before dark, free of
charge, and pays Claude to score again only if enough places have changed. It pays **at most once per alert night**.

Reviewed once against the code (2026-12-31); this is the corrected version. It replaces the first outline.

### When it runs

On a poll that answers SUPPRESS, when all of these hold:
1. A real alert is standing (never a simulation).
2. The time is between one hour before dusk (the opening point) and two hours before dawn.
3. The alert was raised, or last escalated, more than 3 hours before the opening point (`activeSince`). Newer scores are
   fresh enough.
4. No refresh has been paid for tonight, and this process has not already found the cloud unchanged tonight.
5. The poll's level comes from the forecast. If conditions now are beating the forecast, wait, **unless** the scores are from
   an earlier night; then refresh as a real-time scoring, over its shorter period. Otherwise a night when aurora is actually
   showing would keep last night's ratings.

"From an earlier night" means `AuroraNightWindows.currentOrNextDate(activeSince)` is not tonight. The snapshot's `night_date`
cannot answer this, because every confirming poll moves it forward.

### What it does

1. **Free check.** Take a NOAA snapshot and re-run the cloud triage for tonight's period.
2. **Decide.** Pay if the scores are from an earlier night, or if at least 10% of the places read now have changed. Otherwise
   log "cloud unchanged" and stop for the night. A place has changed if:
   - its cloud moved between the prompt's bands (under 30, 30 to 60, 60 to 80, over 80) **and** it was or is now under 75.
     At 75 and above on both sides it is stood down or rated very low either way, so paying would change little; or
   - it has no real score now: it is missing, or holds the "could not be assessed" stand-in.
3. **Record the attempt** in the database. If that write fails, do not pay.
4. **Score** at the alert's standing level, through the same Claude call as today. If no place is viable there is no call, and
   every place is stood down.
5. **Write once**, under the state lock: scores and counts, and the trigger and Kp where the poll's level matches the alert's.
   Level and `activeSince` do not change, so the alert does not read as new. Then save the snapshot.

**The alert's level is left alone.** If the forecast has eased from STRONG to MODERATE, the refreshed ratings still use STRONG's
higher base (4 stars, not 3), as they do all night today. Lowering the level was considered. STRONG returning would then buy
another scoring, possibly within the hour, where today it is free.

### It never makes things worse

| Problem | What happens |
|---|---|
| NOAA has no Kp readings or forecast to give | Nothing paid or counted; wait for the next poll. NOAA's client returns empty or older data, it does not throw |
| Over 10% of places have no cloud reading | Nothing paid. Try again 30 minutes later, 3 tries at most |
| A few places have no cloud reading, or Claude leaves them out | They keep their score if it is from tonight; otherwise they are left out, which already means "not assessed" |
| Claude errors, or leaves out over 10% of places | All old scores stay. No second paid call tonight |
| Alert cleared, escalated, reset or simulated while Claude answers | The result is dropped |
| Restart during the call | Old scores are restored. Not retried, because the attempt was recorded first |

The tries are limited because each re-reads every sampled point from Open-Meteo, which has a daily budget.

After dusk, the period shrinks as the night goes on, so cloud averages can move without the forecast changing. A late first
check therefore leans towards paying. It still pays only once.

### Cost

| | |
|---|---|
| One scoring in October, before the output trim of 2026-11-01 | £0.31 to £0.38 (three on 2026-10-30) |
| One scoring now, **measured** | **about 10p** ($0.14) on average, 16p ($0.21) at most |
| How often | At most once per qualifying alert night. Nothing on quiet nights, or when cloud has not moved |
| A typical month, **estimated** from the measured scorings | about 40p for four refreshes, 65p if each cost the most seen |

Measured on production on 2026-12-31 with the query below, at about 75p to the dollar: 11 scorings from 6 November to
31 December, all on Sonnet 5.5, cost $1.30 (about £1) in total. The averages leave out two suspiciously short replies (next
heading). Eight of the 11 started more than 4 hours before dusk, about four a month. This replaces the earlier estimates of
11p to 17p a scoring and £3 in a high month.

The monthly figure assumes every one of those is paid for; the free check should skip some. It leaves out alerts that stand
for several nights, and any extra viable places from Phase 1, so run the query again after the first real alert.

```sql
SELECT j.started_at, a.evaluation_model, a.succeeded,
       a.input_tokens, a.output_tokens, round(a.cost_micro_dollars / 1e6, 3) AS usd
FROM api_call_log a JOIN job_run j ON j.id = a.job_run_id
WHERE j.run_type = 'AURORA_EVALUATION' AND a.cost_micro_dollars IS NOT NULL
  AND a.called_at >= '2026-11-03'
ORDER BY j.started_at;
```

Rows started more than 4 hours before dusk could have led to a refresh. So could an evening alert that stood into the next
night, which this does not show. Failed calls are logged as costing 0, even if billed. Admin forecast runs are not included.

### Unexplained: two very short replies

| Scoring (UTC) | Input tokens | Output tokens |
|---|---|---|
| 2026-11-07 21:13 | 11,897 | 189 |
| 2026-12-24 05:49 | 8,276 | 135 |

The scoring of 2026-11-26 had almost the same input as the first (11,909) and wrote 6,261 tokens. Both rows are logged as
successes. Either few places were viable, or the reply was incomplete or unreadable and the rest were marked "could not be
assessed". The cause is **not known**: the text of a successful reply is not stored, and a search of production's logs for
24 December found no aurora lines.

What the code shows (2026-12-31): nothing in it explains a reply this short. A refusal or a cut-off is logged as a failure,
and these were not. A reply that ends normally but cannot be read, or leaves places out, **is** logged as a success, with only
a warning in the app's log. The input size does not settle it, because the NOAA alerts in it vary in length.

So Phase 2 does two things. A reply that leaves places without a real score has its text stored in `api_call_log.response_body`,
so the next one can be explained. And the refresh treats those places as changed, so it repairs them once before dark.

### Code

1. A migration adds one nullable date, `refresh_night`, to `aurora_alert_snapshot`. It is set by its own UPDATE before the
   call; no row updated counts as a failure. `save` builds a new row each time, so `save`, `load` and restore must carry it.
2. `AuroraStateCache`: one new locked method applies a refresh if the level, `activeSince` and scores it started from still
   stand and no simulation runs.
3. `AuroraNotifyScorer`: split "work out the scores" from "write them". The NOTIFY path behaves as it does now.
4. A new small class holds the timing, band and retry rules, so `AuroraOrchestrator` gains only a call on its two SUPPRESS
   branches. The night-poll hold is untouched.
5. `ClaudeAuroraInterpreter`: a predicate, beside `fallbackScore`, for the "could not be assessed" stand-in. Callers do not
   read its text. An unreadable reply comes back as a successful result full of these, so the 10% rule must count them.
6. `AuroraPollingJob`'s scheduler line says when a poll refreshed; today it would say "alert unchanged".
7. `AuroraResultHandler`: store the reply's text on the log row when any place sent came back without a real score. The row
   stays a success, and nothing else about the first scoring changes.
8. `reference/aurora.md` and the changelog.

No change to the prompt, model, frontend, Kp rules or triage rules. The paused batch is not involved.

### Tests

- Timing: an alert raised at 06:00 refreshes at the opening point; not before it, not twice, not within 2 hours of dawn. One
  raised 2 hours before the opening point does not.
- Restarts: before the check, during the call and after a success or failure never lead to a second paid call.
- Free check: 9% changed pays nothing and is not repeated; 10% pays once. 78% to 85% does not count; 70% to 85% does.
- Real-time conditions wait when the scores are tonight's, and refresh when they are last night's.
- STRONG with the forecast eased to MODERATE scores as STRONG; STRONG returning pays nothing.
- A simulation, a hold and a CLEAR never refresh. A forecast below MODERATE by day does not, and one that recovers does.
- Each row of the table above: tries 30 minutes apart, the third the last, and a dropped result changing no field.
- `refresh_night` survives save and restore (Testcontainers, proven in CI).

## Checking it worked

**Phase 1.** After release, compare one alert night's `cloudPercent` with the forecast for it. Each triage line logs the hours
it read.

**Phase 2.** Each check logs one line: how many places changed, whether it paid, and why. After three alert nights, read
those lines beside the cost query. If it nearly always pays, or never does, revisit the 10%.

## Not in this plan

- Real cloud for tomorrow and later manual nights. The data is already in the reply, but it changes what those rows mean.
- Weighting cloud by the hours of highest Kp.
- Adding cloud layers against taking the largest. Changing it would move every aurora rating, so it needs its own evidence.
- Map wording that explains why astro and aurora can differ.
- Lowering a STRONG alert when the forecast eases (see Phase 2).

## Decisions for the owner

1. **Build Phase 1 now, alone?** It fixes the wrong hours. **Decided 2026-12-31: yes.**
2. **Build Phase 2, and when?** **Decided 2026-12-31: build now.** The owner first chose to wait for the measured costs and one
   real alert after Phase 1, then dropped the wait for the alert once the costs were in.
3. **Leave the alert at STRONG when the forecast eases?** Built as recommended: yes. Ratings stay generous on those nights, as today, but
   no second scoring is bought.
4. **The free check's 10% line.** Built as recommended: 10%. It is a judgement, not a measured figure.
