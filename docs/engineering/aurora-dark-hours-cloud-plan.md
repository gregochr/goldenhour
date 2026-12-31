# Aurora: judge cloud over tonight's dark hours

Status: **Phase 1 built (2026-12-31); approved by the owner the same day. Phase 2 (the paid refresh) is deferred, not approved.** One PR each.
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

## Phase 2: refresh once before dark

Phase 1 alone still leaves a 06:00 scoring using a 06:00 forecast all night. Add at most **one** re-scoring per alert night,
on the first poll at or after the refresh point (one hour before dusk), when all of these hold:
- a real alert is standing (never a simulation) and this poll answers SUPPRESS, not a hold or a CLEAR;
- `activeSince`, which every first scoring and escalation sets, is more than 3 hours before the refresh point. Newer scores
  are fresh enough. Scores carried over from last night always qualify;
- no refresh has been attempted for tonight.

**What it scores.** Always as a forecast (`FORECAST_LOOKAHEAD`), over the later of now and dusk to dawn, even if the first
such poll falls after dark. It uses the level NOAA forecasts for the rest of tonight, not the standing one: SUPPRESS also
covers a STRONG alert whose forecast has eased to MODERATE, which would otherwise keep STRONG's higher base rating. If that
forecast is below MODERATE, it does not refresh. The alert's own level, `activeSince` and state do not change, so the
alert does not read as new.

**It never makes things worse.** Most failures here look like success, so each is named. The old scores all stay if:
- the fresh NOAA snapshot has no Kp forecast (the client fails open and does not throw);
- any candidate's cloud could not be read;
- Claude returns an error, or any place comes back as the 1 star "could not be assessed" fallback. The parser must report
  that explicitly; do not match on its text.

**One write, at the end.** `AuroraNotifyScorer` writes the trigger and counts before Claude answers. The refresh computes
everything first, then makes one locked `AuroraStateCache` write of scores, counts and trigger, and only if no simulation is
running and the level and `activeSince` are unchanged. Then it saves the snapshot.

**One attempt, even across a restart.** Scoring took about 4 minutes in October and shutdown waits 30 seconds, so a deploy can
land in the middle. The attempt night is stored **before** the Claude call, by its own UPDATE, in one new nullable column on
`aurora_alert_snapshot` (a migration, proven in CI). `save` builds a new row each time, so `save`, `load` and restore must
all carry it. If that UPDATE fails, do not refresh. A failed or interrupted attempt is not retried that night.

**Cost.** One more scoring on an alert night that qualifies, nothing on quiet nights. About 35p on the October figures, and
possibly more after Phase 1. Read the real viable counts and costs from production before building this.

**Tests.** Fires once at the refresh point; not before it, not twice, not after a restart mid-call; not within 3 hours of a
scoring; carried-over scores are replaced; STRONG easing to MODERATE scores as MODERATE; first poll after dark still scores
as a forecast; each named failure keeps the old scores, counts and trigger; a CLEAR, escalation or simulation while Claude
answers drops the result; an escalation afterwards scores normally.

## Checking it worked

Before Phase 1 is released, compare the two windows for one real daytime run at a few places (Durham coast, Lakes, Dales).
After release, log the period used on each triage line and compare one alert night's `cloudPercent` with the forecast for it.

## Not in this plan

- Real cloud for tomorrow and later manual nights. The data is already in the reply, but it changes what those rows mean.
- Weighting cloud by the hours of highest Kp.
- Adding cloud layers against taking the largest. Changing it would move every aurora rating, so it needs its own evidence.
- Map wording that explains why astro and aurora can differ.

## Decisions for the owner

1. **Build Phase 1 now, alone?** It fixes the wrong hours. **Decided 2026-12-31: yes.**
2. **Phase 2's spend:** one more scoring on a qualifying alert night, about 35p on October's figures. Recommended: decide after
   Phase 1 has run on a real alert and its cost is known.
3. **If Phase 2 goes ahead:** score at the level now forecast, not the standing one, and skip it when scores are under 3 hours
   old at the refresh point. Recommended: yes to both.
