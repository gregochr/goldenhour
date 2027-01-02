# Would blending weather models forecast low cloud better?

**Status:** **PASSED**, 2026-12-30 (§9). The plan below was fixed before any score was computed (§7, §8). Next: §5 step 1. **Measurement only:** no production code, no Claude spend, no
Open-Meteo API calls. A pass leads to a second plan, never straight to a rating change.

## 1. Why

Low cloud towards the sun decides whether the light gets through. On sunsets it is wrong by about 23 points on average, and a
later look on the day does not reduce that (`morning-sunset-refresh-plan.md` §10). So the lever is the source, not the timing.

Our near-term cloud matched one model value for value when checked: the Met Office 2 km (`evening-tomorrow-sunset-plan.md` §1).
Averaging several models often cancels part of each one's error.

**What is different from the closed studies.** `low-cloud-disagreement-plan.md` asked whether other models could *flag* a missed
deck, only when ours said clear, and judged them by ERA5. This asks whether a *replacement number* is better in every case, judged
by observations. Its result (§3 there) was seen before this was written; none of its data is reused.

## 2. Data, all checked reachable on 2026-12-30

| What | Where | Notes |
|---|---|---|
| Past model runs | `openmeteo` public bucket, `data_run/<model>/<date>/<run>/cloud_cover_low.om` | One point reads in about half a second. Free, and outside the API allowance |
| When each run was available | `created_at` in the run's `meta.json`, or the file's own timestamp if later | 9% of Met Office low-cloud files land over 15 minutes after `created_at` |
| Hourly Met Office runs | `met-office-atmospheric-model-data` public bucket, `cloud_amount_of_low_cloud` | Fills the hours the Open-Meteo archive drops. Two-year archive; only the afternoon look needs it |
| Observed cloud | NOAA GHCNh hourly, 2026 UK files, airport reports only (`FM15`, `FM16`) | Up to four layers with amount and base height. 58 stations with over 1,500 reported hours since 1 October |

Models: `ukmo_uk_deterministic_2km` (ours), `dwd_icon_eu_native`, `meteofrance_arpege_europe`, `ncep_gfs013`, `ecmwf_ifs025`.

**The archive is rolling, about three months.** On 30 December it began on 27 or 28 September (ICON-EU native on 6 October). Each
day of delay loses a day, so extraction comes first and its output is kept.

**Reading traps, settled now.** Take times from each file, not `meta.json` (GFS low cloud starts an hour late). ECMWF is three-hourly:
interpolate linearly to the event hour. ICON-EU is on its native grid: nearest cell, from `data/dwd_icon_eu_native/static/coordinates.om`.
Everything else is the nearest grid cell too. Eight runs are missing across the five models, no whole day.

**Why observations and not ERA5.** ERA5 is a 31 km model from the same centre as one candidate. It would flatter a smooth blend and
penalise a sharp 2 km model.

## 3. The question, fixed before any score is computed

**Unit.** One station, one sunrise or sunset, one look. Three looks: the afternoon run (150 minutes before sunset, sunset only),
the overnight (05:00 UTC, today's two events) and the evening (21:00 UTC, tomorrow's two).

**Truth.** Low cloud is present when any reported layer is broken or overcast (5 eighths or more) with a base below 1,500 m, **or in fog**:
vertical visibility reported (`VV`), or visibility under 1 km with `FG` (not shallow, patchy or partial fog), read from the raw report
in `REM`. Use the airport report nearest the event hour, within 40 minutes. "Nothing significant" and CAVOK (stored as `CLR:00`) count as
no. A report with no usable cloud group (`//////`) is dropped and counted, never read as clear. The other report type (`FM94_1`) keeps one
layer, often not the lowest, and is not used.

**Which run each model may use.** The newest that was really available 15 minutes before the look, for every model. Overnight and evening
need only the archived three-hourly Met Office runs, because the hourly ones reach about 12 hours. The afternoon also uses the hourly runs
from the Met Office bucket, treated as available 4 h 40 min after their start, the slowest Open-Meteo lag seen on 30 December (4 h 36 min) rounded up.

**Split by date.** Tuning: 6 October (when the ICON archive starts) to 14 November. Test: 15 November onward, scored once. Low cloud was more
common in the test days (55% against 42%), so lines set in tuning will be a little off for everyone; they are **not** re-fitted.

**Candidates, chosen between on tuning days only.** At most four: the equal mean of all five; the equal mean without GFS; the Met
Office at half weight with the other four sharing the rest; and the best single other model. Missing any member drops the unit for
every candidate.

**Two things to beat.** A 2 km model read at one point loses to any smoother number, even when the extra models add nothing. So the
candidate must beat (a) the Met Office at the point, and (b) **the Met Office averaged over the cells within 10 km**. If (b) alone explains the gain,
that is a free improvement needing no other model, and is reported as such.

**A fair line for each.** A blend is smoother, so a fixed 60% line would treat it differently. Each forecast, ours included, gets its
own line from the tuning days, set so that it calls low cloud as often as it was observed (at a tie, the higher line). Ours at the present
60% is shown too.

**Score.** The share of wrong calls: forecast and observation on different sides.

**Pass needs all of, on the test days:**

1. wrong calls at least **15% fewer** than (a) at its own line, and also fewer than ours at 60%;
2. the 95% lower bound of that reduction is above zero (paired, resampling blocks of 5 whole days, 2,000 draws);
3. wrong calls fewer than (b), again with the lower bound above zero;
4. no harm shown, meaning no 95% bound wholly on the wrong side, for either kind of error (missed low cloud, or low cloud that never
   came), for sunrise or sunset, or for any of the three looks.

**Otherwise:** a gain with its lower bound above zero but short of the rest is **weak**: recorded, not acted on, and not proof that blending fails. Fewer
than 30 test days, 50 stations or 500 observed low-cloud units is **inconclusive**. No threshold is changed afterwards.

**What it can detect** (simulated with assumed error rates, not data): a true 20% cut passes rules 1 and 2 about 82 to 92% of the time, a true 15% cut about
half, a true 10% cut 8 to 19%, and no gain at all 1% or less. Counts before scoring: 43 test days to 27 December, about 4,800 units.

**Shown, but unable to change the verdict:** the verdict without fog; four regions; average error in points; each model alone; results by lead, by how much the models
disagree, and on days with and without rain; mean of three stations roughly along one sun line, as production averages three points; the
Met Office 10 km global model as a sixth member; mid and high cloud is out of reach, because airport reports omit it.

## 4. Steps

| Step | What | Who |
|---|---|---|
| B1 | Extract each model's low cloud at every station for every needed run; keep the small result. No scoring | a session, no owner action |
| B2 | Parse observations; check the counts, the drop rate, fog and that CAVOK is read as clear. No scoring | a session |
| B3 | Commit the scoring script and its tests, then run it on tuning days; record the chosen candidate and lines here | a session |
| B4 | One scoring of the test days; write the result here | a session |

Python in `scripts/low-cloud-blend/`, with `omfiles` and `numpy` pinned, tests offline. Sonnet writes it. The extracted values
are public data and small, so the tables behind the verdict can be committed.

## 5. If it passes

1. **Does it carry over to our places?** Replay the blend at production's own points and count which stand-downs and stars
   would have changed. Set beside the owner's "How was it?" ratings, however few.
2. **Shadow capture.** Store the blended number beside today's for at least three weeks, shown to nobody, and score it again.
3. **Then use it,** in its own reviewed plan. It changes a prompt input and the 60% stand-down line, so it needs the Sky Eval gate.

**What it would cost.** The horizon points are at most about 2,000 weighted calls a cycle. Four more models would add between half of
that, if Open-Meteo weighs them as extra variables, and four times it, if each model is charged in full: about 3,000 to 24,000 calls a
day on top of about 8,000. That needs the paid plan. Third-party pages give 29 US dollars a month for a million calls (about 33,000 a day); **not confirmed
on Open-Meteo's own page.** Measure one request's real weight before subscribing. Reading the public bucket directly might avoid it.

## 6. Limits

- Stations are mostly airfields: flat, low and often coastal. They stand in for points 113 km towards the sun, not for viewpoints.
- One autumn and early winter. Summer low cloud, sea fret above all, is not tested, so a pass covers October to March only.
- Automatic stations look straight up, so scattered cloud is read less well. Random error in the truth hides part of any gain, which makes 15%
  harder to reach, not easier.
- Stations near each other share a sky, which is why the bounds resample whole days.
- Observations also feed these models' starting points. That helps all of them at short range, not the blend alone.

## 7. Review record (2026-12-30)

One read-only reviewer, barred from computing any skill. Changed as a result: half the stations dropped (their report type agreed with airport
reports only 57% of the time); fog counted, having been mostly lost or read as clear; the smoothed Met Office added as something to beat; the
"give the Met Office the next run" rule removed, first as unfair and then as unnecessary, since hourly runs are published; no-harm rules
judged on bounds rather than sign; extraction traps and ties settled.

## 8. Settled before scoring (2026-12-30)

Data collected and scoring code reviewed with no forecast compared with any observation. Confirmed then:

- The 1,500-hour rule counts airport-report hours only, which gives **55** stations, not 58 (minimum 50). Last day 27 December. No reports exist for
  10 to 12 November, so tuning has 37 days and 9,543 units; test has 43 days and 11,590.
- Hourly and archived Met Office values agree to 0.2 points. Every grid was proved against the Met Office one.
- A forecast calls low cloud at or above its fitted line; ours today is above 60. An unusable report gives way to the next nearest within 40 minutes.
- Rule 4 is seven checks against the Met Office at the point: missed, false, sunrise, sunset and each look. Harm means a one-sided 95% bound on extra
  errors above zero.
- Not built, all descriptive: rain days, the 10 km global model, three stations on a sun line.

## 9. Result (2026-12-30): PASS

Chosen on tuning days: the **equal mean of the Met Office, ICON-EU, ARPEGE and ECMWF, without GFS** (2,051 wrong calls of 9,543, against 2,753 for the Met
Office). Scored once on the 43 test days, 11,590 units, 55 stations. Full tables: `scripts/low-cloud-blend/data/result.md`. The wrong-call counts were
recomputed with separate code and agree to within 11 calls (line rounding at ties).

| | Wrong calls | Missed low cloud | Low cloud that never came |
|---|---|---|---|
| Blend | 21.5% | 1,027 | 1,468 |
| Met Office at the point, own line | 26.6% | 1,344 | 1,733 |
| Met Office at 60%, as now | 26.8% | 1,194 | 1,913 |
| Met Office averaged within 10 km | 25.7% | 1,301 | 1,672 |

(The first column is from the scorer; the two error counts are from the recomputation.)

- **Rule 1:** 19.1% fewer than the Met Office at its own line (needs 15%), and fewer than at 60%. **Rule 2:** lower bound 15.9%.
- **Rule 3:** 16.0% fewer than the smoothed Met Office, lower bound 12.1%. Smoothing alone gave 3.7%.
- **Rule 4:** no harm in any of the seven checks; the blend had fewer errors in every one. Leaving fog out also passes (19.5%).

**Read with care**

- About one call in five is still wrong. The average error in points hardly moves (29.5 against 29.9), so the gain is in which side of the line
  a forecast falls, not in a precise percentage. **The blend's own line is 47, not 60:** putting the blend behind today's 60% rule was not tested.
- Production averages three points 113 km towards the sun, which is already some smoothing. The smoothed comparison (16%) is the safer guide.
- October to December only.
- Descriptive: when the five models were within 20 points of each other the blend was wrong 4.6% of the time; when they were 50 or more apart, 31.5%.
  That is a possible confidence signal, and a new question with its own plan.
