# The low-cloud blend for every day we rate: one build

**Status:** plan, 2027-01-01, revised the same day after an adversarial review (§9). Steps T0, T1 and T2 are built; nothing else here is (the release, the hidden days and every switch are still to come). It joins two things: `low-cloud-blend-rescue-plan.md` (today and tomorrow, **being built now in another session, hidden mode first**)

**Settings moved (2027-01-01):** `low-cloud-blend-switches-plan.md` replaces both configuration keys with checkboxes on Operations, Model Config, saved in `low_cloud_blend_change`. Where this plan says to set `further-mode` (or `mode`) to a value, tick the matching box; no restart is needed and no key or environment variable exists.
and the two-days-ahead pass in `two-day-low-cloud-plan.md` §11. That first build is not reopened: this plan is the layer on top of it.

**⚠️ The order of the switch-ons changed later on 2027-01-01: §10 replaces the waits in §5 and §6, the three-days-ahead rule in §7, and the hidden days in `low-cloud-blend-rescue-plan.md` §6.**

**Order of work, accepted by the owner on 2027-01-01:** build now, run hidden, switch on if it looks right, and let January decide whether it stays. The owner makes each switch. This replaces "nothing is built before January" in `two-day-low-cloud-plan.md` §11.

## 1. What the reader gets

| Day | Today's number | After |
|---|---|---|
| Today, tomorrow | Met Office 2 km | the same, and the blend gives stood-down slots a second look (the rescue plan, unchanged). **If January passes it, the blend for every slot** (§7a) |
| **Two days ahead** | Met Office 10 km | **the blend, for every slot rated that night** (but see "Settled weather" below) |
| **Three days ahead** | Met Office 10 km | the blend too, but only once January has passed it (§7) |

On 44 past days the blend made 14% fewer wrong low-cloud calls two days ahead. Of places it called open, 72% were still open on the next day's number, against 65% now. So two-day stars may survive the night more often. That is a guess from
low cloud at airports in all weather, at a line of 60. Nothing here has tested stars, and more than a quarter of calls will still be wrong.

**Why the two halves differ.** As a full replacement the blend also made 17% fewer wrong calls for today and tomorrow. But the slots it newly stood down were right only 63% of the time across the UK, 54% at the airports near our places and 51% there at sunrise, against 68% and about 82% for the
slots it let back in. A wrong stand-down hides a good morning. So it starts by only letting slots back in, and January decides the rest. Two days ahead it passed as a full replacement, and it works in both directions: some slots lose stars.

**Settled weather.** The nightly run skips a whole region while its rating is fresh enough, and in settled weather that is 36 hours (`BriefingCandidateCollector`, `FreshnessProperties`). So a region rated three days ahead is not looked at again two days ahead, and while only
two days ahead is switched on, its star is still from today's number. The hidden days count these slots. The plan accepts them; re-rating them instead would cost extra Claude calls, and is put to the owner with a price if they are common.

## 2. The rule two and three days ahead

For an ordinary sky slot (never a wood) with `daysAhead` 2 or 3, when all four models are present at the event hour and the trend hours at the three cone points, and at the event hour at the far point, **the blend replaces today's number for every low-cloud figure from the sun's side.**
Triage's 80% line, the evaluation row and Claude's message all see it; `slot_atmosphere` keeps today's numbers, as in the first build. Any of those missing means today's number, for the whole slot. If only an upwind figure is missing, the upwind line is left out, as in the rescue plan.

- **The mean** is the rescue plan's: four whole percents averaged, rounded half up, then the cone's integer mean. `best_match` is the Met Office member; from the overnight look, at the event hour, October to March, it *is* the 10 km model (checked live, `two-day-low-cloud-plan.md` §10). The 2 km model reaches 54 hours and is at least about 3 hours old when used, so a daytime run can still be on it. A slot two or three days ahead therefore has a blend only if the event's hour is at least 51 hours after the time of the look; otherwise it keeps today's number. The scheduled overnight look is always about 52 hours or more ahead, and it follows sunrise, so the rule covers summer. **The 51-hour rule covers the event hour only:** the trend hours before a two-day sunrise can be as near as 48 hours, and may then come from the 2 km model. This is part of the untested trend assumption looked at in the hidden days.
- **The tables are not the rescue plan's.** Each day ahead has its own, frozen in `scripts/low-cloud-blend/data-twoday/choice.json` (sha256 `b398278a…d39e`, `table_blend`). Using the one-day table would be wrong.
- **The far point (226 km) has its own table per day ahead,** made by step T0 on 2027-01-01 because only the cone had been extracted: on the same tuning days, from forecasts alone. Its target is the cone table's: the 2 km model's far point seen **one day ahead**. It needs the four models' far point at two and three days
  and the 2 km model's at one, read by the land-cell and gap rules of `two-day-low-cloud-plan.md` §10. It goes in a **new file**, `data-twoday/far-choice.json`, because January's scorer refuses to run if `choice.json` changes. It has had no skill test and January will not give it one.
- **Places where `best_match` is not the Met Office** (the far south and south-east, as the rescue build works out) keep today's number.

| Reading | Two and three days ahead |
|---|---|
| Cone; trend hours, and so "building" and "clearing" | blend, that day's cone table |
| Far point; upwind point at the event | blend, that day's far table |
| Upwind point now | blend, the first build's **one-day** far table: that hour is today, and comes from the 2 km model |
| Mid and high cloud, the opposite horizon, overhead, pressure levels | unchanged |

The trend hours and both upwind hours were never scored. They follow the cone and far tables as an assumption, looked at in the hidden days.

**Claude's instructions, the message layout, its labels and the output schema do not change.** Only figures do. The Sky Eval sends fixed messages that never pass through the blend, so it cannot test this; §6 has the check that can. If the
build has to change any wording, it stops and the Sky Eval gate applies.

## 3. What changes in the code

Everything reuses the first build: its four-model request, parser, fallback, blend arithmetic, mode property and recording. **No new Open-Meteo calls while the first build's request is on:** it already returns seven days for every point, two- and three-day slots'
points included. If January ends the rescue and keeps this, the extra fifth of a call per point belongs to this build.

| Piece | Change |
|---|---|
| Setting | a second one, `photocast.low-cloud-blend.further-mode`: `off` (default), `record`, `two-days`, `two-and-three-days`. Unknown fails startup. The four-model request is sent when either setting needs it |
| Tables | the two days' cone and far tables beside the one-day ones, chosen by `daysAhead`; a slot with no table for its day is never blended |
| The swap | the same place as the rescue (`ForecastService`, between the readings write and triage, so the readings keep today's numbers), for every eligible slot and not only refused ones |
| Record | every blended figure Claude would be sent (cone, far, each trend hour, both upwind), today's cone and far values on the evaluation row, and **whether the blend was used** (`blend_used`, V261) on the row and the disposition |
| Retry (`BatchRetryService`) | a two- or three-day slot first sent on the blend is retried on the blend (see below) |
| Admin force-submit | stays on today's number, as in the first build |

`solar_low_cloud` keeps meaning "what was used".

**The retry rule (built in T2; it replaces "or left alone if it is not available").** A slot two or three days ahead whose first request used the blend gets the four-model prefetch and is retried on the blend.
If there is no blend for it now (common for a two-day sunrise: by the retry its event hour may be under 51 hours away), it is retried on today's number, as any slot without a blend is, **except** that if today's number would stand it down on low cloud
(`WeatherTriageEvaluator.refusesLowCloud`) it is left failed, with no row and no stand-down. The same holds if the prefetch fails or has no weather for the slot: it is read on demand on today's number. A prefetched read with no directional cloud (a partly failed cloud prefetch) is read once on demand too, and a slot with none there either is left failed, never rated without it. Today's and tomorrow's rescued slots keep their own rule (no blend means left failed).
A slot first sent two days ahead and retried after UK midnight is a tomorrow slot and follows that rule too. The retry prefetch runs when either the rescue or a further-ahead swap is on.

## 4. Everything else that reads the number

| Reader | What happens |
|---|---|
| **Claude's message: "solar blocked" at 60** (`PromptBuilder`) | the label follows the blend. About a fifth of past two-day slots change sides at 60, so this, not the 80 line, is probably the biggest effect on stars |
| Forecast history ("more low cloud expected on the horizon") | gives no cloud reason when one look used the blend and the other did not. The tables make high readings as *common* as the next day's, not the same, so a 20-point step can be the change of source alone |
| Admin force-evaluation picks two and three days ahead | chosen from the briefing's verdict, so from today's number; unchanged |
| Cloud verification (`GET /api/admin/cloud-verification`; no screen shows it) | blended rows are in none of today's-number groups; `blendUsed` holds them all and `blendUsedByDaysAhead` splits them by day ahead into all, veto fired, veto not fired, uncapped and capped |
| The briefing's own verdict and written summary | keep today's number. A star wins for the place itself. The side effects the rescue plan accepts apply here too, and are counted |
| Trip-plan updates, hot topics, conditions | they read stars or their own weather; unchanged |
| **The drift rerun on 27 January** (`skipped-slot-drift-plan.md`) | either blend would spoil it: the rescue changes which slots are skipped and how they end, not only the reading. Rule fixed now, before that data is seen: **it uses only slots whose skip and next look both come before the first switch-on.** Hidden mode changes nothing it reads. Fewer days may mean no answer |
| Ask PhotoCast | reads served stars; unchanged |
| Exports of the tables (`scripts/`) | a row with `blend_used` true holds the blend, not today's forecast. The rescue plan's filter (`blend_rescue AND solar_low_cloud <> met_solar_low_cloud`) misses the rows swapped two and three days ahead: drop `blend_used` rows (older rows, with `blend_used` null, by the rescue filter), or end before the switch-on date |

## 5. Steps

| Step | What | Who | Gate |
|---|---|---|---|
| T0 (**done** 2027-01-01, `data-twoday/far-choice.json`) | Far-point tables for two and three days, from the archive, tuning days only, forecasts only. Python vectors for the Java tests | PR | by 8 January; CI, Codex |
| N1 | The first build's hidden mode | the other session | as its plan |
| D0 | The drift rerun's cut-off date in `drift.py`, with tests | PR | before the first switch-on |
| N2 | The first build's `rescue` mode, with its retry, history and verification changes | the other session | as its plan |
| T1 (**built**) | `further-mode` with `off` and `record` | PR, after N2 merges (both change the same places) | CI, Codex |
| T2 (**built**) | `two-days` and `two-and-three-days`, extending N2's retry, history and verification | PR, after T1 | CI, Codex |
| T3 | Release; set `record` for at least 3 full days. Its own hidden days, because it follows N2 | owner | §6 |
| T4 | The star check's sender (a script, never in the app), then the check itself | PR, then owner | §6; price agreed first |
| T5 | Set `two-days` | owner | §6 |
| T6 | January's scoring, on or after 30 January | me | §7 |
| T7 | **If January passes ruling out: the blend for every slot, every day** | PR, then owner | §7a |

The two settings are switched on **on different days, at least 3 apart**, the rescue first. Otherwise a change in the stars could not be put down to either.

## 6. Marks for the hidden days

Over at least 3 full days, for two-day slots, all of:

- all four models present for at least 95% of them, outside the excluded areas;
- the stored blend and an archive replay (`twoday_*.py`) fall on the same side of 80, **and** of 60, for at least 90%;
- the share over 80 is within 3 points of the archive replay's for the **same** slots. (Comparing it with today's number would not work: over three days that gap swung from 57 points fewer to 27 more on past days);
- no cloud request refused for the limit, and the day's calls no higher than the first build's own.

**The star check, before switching on.** Hidden mode cannot show what Claude does with the new figures, and here they change for every slot. Take two-day slots from the hidden days that are at 80 or under on both numbers, and send each to the live model twice, once with each number: 50 where the blend
is at least 20 points higher, 50 where it is at least 20 lower, 50 where it moved by under 10. Send 50 more twice with *today's* number, to show how much stars move by chance. That is 400 ratings. **The price is worked out and put to the owner first.** Nothing is shown to readers. Stop and look if:

- in the small-move group, 25 points or more above the chance group change stars; or
- where the blend is 20 points higher, the average star does not fall; or where it is 20 lower, does not rise.

This catches gross faults. It is too small to prove the stars are better, and nights in a row resemble each other.

After switching on: about 3 days in, list two-day stars beside the next day's, and how many became stand-downs, against the fortnight before.

## 7. January

`two-day-low-cloud-plan.md` §6 stands: events 1 to 28 January, the same five rules, nothing refitted, archive replay only, never rows from the live app.

- **Two days ahead** passes: it stays on. It does not: `further-mode` goes back to `off` (or `record`). Not enough data: the owner decides.
- **Three days ahead** had no verdict in the autumn. Fixed here, before any January day is scored: it is switched on only if it meets the same five rules in January, **and** two days ahead passes too.
- The two halves are judged separately. Either can stay without the other.

## 7a. If January passes it: the blend for today and tomorrow in full

Owner, 2027-01-01. `low-cloud-blend-fresh-days-plan.md` §3 already tests both halves in January. This step follows **only if both pass**: letting slots back in, and ruling them out (at least 60% right, and at least half right at sunrise, at sunset and in the north). Those marks are not changed here.

- **What:** a further value of the first setting, `photocast.low-cloud-blend.mode: full`. Every ordinary sky slot for today and tomorrow reads the blend for every sun-side low-cloud figure, with the rescue plan's own one-day tables, as §2 does further ahead. The 60% line and the thin-strip line (80%) do not move.
- **Before switching on:** the same star check as §6, on today and tomorrow's slots, priced first; and the count of slots newly stood down at the owner's own places, listed by name for a few days.
- **Order:** on a different day from any other switch, at least 3 apart.
- **If ruling out does not pass,** letting slots back in stays (if it passed) and this step waits. By the fresh-days plan's own estimate a blend as good as it has looked passes only about 68% of the time on 28 days, so a miss may mean unproven. Another try needs new days and its own plan.
- **The website's graph** ("Could PhotoCast look further ahead?") shows today's numbers. It is redrawn only after a switch has stayed on, by measuring the blend's average gap from ERA5 on the same dates as today's number. The 14% and 17% above are wrong calls, not that gap, and are never used to redraw it.

## 8. Risks

- **Both directions.** A two-day star can now be lost to the blend as well as gained. Places will still change side overnight; this should happen less, not stop.
- **The hand-over remains.** Two days ahead is the blend and one day ahead is the Met Office 2 km. §7a ends that, if January allows it.
- **Other work on the models.** Another session is testing a different set of models (`low-cloud-more-models-plan.md`). A change of member needs new tables for every day ahead; the build keeps members and tables in one place, and this plan does not wait for it.
- **Claude spend.** Slightly more two-day ratings, because fewer are stood down.
- **Going back:** set `further-mode` to `off` and restart. No data to undo; the next look replaces the stars.

## 9. Review, 2027-01-01

One adversarial reviewer checked the draft against the code. Changed: settled regions that are not re-rated; the drift rerun's cut-off; the step order; the far table's target and its own file; the one-day table for "upwind now"; daytime admin runs; an 8-point mark that past days would have failed 30 times in 79; the star
check's size and what has to be recorded for it; the label at 60; and wording that claimed too much about stars. Confirmed: the swap point reaches triage, the stored row and Claude's message; the 80 line; nothing in skipping, retraction or stability breaks when a slot goes from two days to one.

## 10. Faster order (owner, 2027-01-01)

The owner asked why parts already shown to work on past forecasts should wait, and accepted this order. January confirms what is already on; it no longer allows it.

| When | What | First |
|---|---|---|
| Release day | `rescue` for today and tomorrow | nothing: `rescue` records the same figures as `record`, so the hidden-day marks of the rescue plan §6 are read while it is live |
| Release day | `record` for two and three days ahead | nothing |
| The next day | `two-and-three-days` | the star check below, on that night's slots |
| After January | the blend for every slot, today and tomorrow (§7a) | unchanged: ruling out was right only 54% of the time near our places, 51% at sunrise |

**Why the waits go.**
- *Three hidden days:* every row keeps today's figure, the blend's and which one was used, whichever mode is on. §6's marks are checked on the first live nights. A miss means the setting goes back.
- *Three days between the two switches:* that was to tell their effects apart. `blend_used` and `days_ahead` on each row do it.
- *Three days ahead waiting for January:* a settled region rated three days ahead is often not rated again at two, so leaving it off would keep today's number on some two-day stars (§1, "Settled weather").
  It made 19.9% fewer wrong calls on past days by the same method, **but its pass mark was not set beforehand**, so this is a judgement and not a pass. If its own January result fails the five rules of §7 it goes back to `two-days`, even if two days ahead passes.

**What it costs.** The drift rerun on 27 January can use only slots whose skip and next look both came before the first switch-on, so it will probably have no answer. Accepted.

**The star check, as now run.** One night is enough if the groups fill; otherwise the next night is added. Marks as in §6, on Haiku 5.5 (thinking), up to $1 approved.
- Two days ahead: 50 slots where the blend is at least 20 points higher, 50 at least 20 lower, 50 that moved by under 10, and 50 sent twice on today's number for chance. At most 80 on both numbers.
- Three days ahead: up to 20 higher and 20 lower, judged by direction only. Fewer than 10 in either group: no verdict for three days ahead, and only `two-days` is switched on.
- A group of two-day slots under 30 waits for the next night.
- It uses the exact messages production sent, with only the sun-side low-cloud figures and the labels they drive replaced. Before anything is sent, rewriting each message with today's own figures must give back the same bytes.
- The scripts and the commands are in `scripts/low-cloud-blend/star-check/README.md`. The chance group is drawn from the remaining two-day slots, whatever their move, and the estimated cost is about $0.25.

**After switching on,** about 3 days in: the lists in §6 and in the rescue plan §6, as before.
