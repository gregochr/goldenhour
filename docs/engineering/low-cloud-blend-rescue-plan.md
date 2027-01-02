# Letting sunrises and sunsets back in with the low-cloud blend

**Status:** plan, 2026-12-31, revised after one adversarial review (§8). B0 passed 1 January 2027 (§5). B1 merged 1 January (#2879); B2 (mode `rescue`) built. Follows `low-cloud-blend-at-our-places-plan.md` (Parts A and B, passed) and `low-cloud-blend-fresh-days-plan.md` (January's marks).

**Settings moved (2027-01-01):** `low-cloud-blend-switches-plan.md` replaces the configuration key of §4 with a checkbox on Operations, Model Config, saved in `low_cloud_blend_change`. Where this plan says to set or unset the mode and restart, tick or untick the box; no restart. The switch-on time is in that table, not written here.

**Two and three days ahead:** `low-cloud-blend-all-days-plan.md` adds a second setting on top of this build. It changes nothing here, except that its §4 sets a cut-off for the 27 January drift rerun at the first switch-on.

## 1. What the reader gets

Today a sunrise or sunset for today or tomorrow is stood down when one forecast puts low cloud over 60% at the sun's horizon. With this change the blend of four forecasts gets a
second look at those slots only. If the blend says 60% or less, the slot goes to Claude for a rating. **It never rules anything out.**

On 67 past days this was 37 slots a day on top of about 193 rated (+19%). They were truly clear of low cloud 68% of the time across the UK and about 82% near our own places,
so between one in five and one in three will still have low cloud in the way.

**Owner's order (2026-12-31):** build it whole; run it hidden a few days; switch it on in January if that looks right; January's marks on the 30th decide whether it **stays** on.

## 2. The rule

A slot is **rescued** when all hold:

0. it is an ordinary sky place: never a wood, whose message does not read the horizon;
1. it is for today or tomorrow (`daysAhead` 0 or 1; a retried past slot is never rescued);
2. triage rule 1 refuses it on today's number, exactly as now (over 60, or over 80 for a thin strip), read from the solar horizon and not from the observer's own cloud;
3. the four models are all present at the event's hour at all three cone points **and** the far point;
4. the blended cone, through the frozen table, is **60 or less**.

A rescued slot then meets rules 2 and 3 (rain, visibility) as now. Anything missing means no rescue: today's answer stands.

**The numbers** copy `scripts/low-cloud-blend/cone_common.py` and `data-cone/choice.json` (sha256 `e4be93a9…8ba2`) exactly: per point, the mean of four whole percents rounded
half up; the cone is the integer mean of its three points rounded down; then `table_cone`, or `table_far` for the far point. Java tests check against vectors produced by the Python.

**One difference from the test.** The live request uses `best_match` as the Met Office member, so today's number is byte for byte what it is now and the request stays at twelve
variables. `best_match` is the Met Office 2 km model over nearly all our area, but switches model near the south coast and east of 1.8°E. Naming the Met Office model as a fifth would cost 1.5
calls a point, not 1.2. B0 mapped where the two differ, and **a point there has no blend**, so a slot reading one is never rescued and keeps today's answer:

- south of 50.0°N, all the way from Scilly to the Strait of Dover;
- east of 1.6°E, at every latitude;
- the corner between: south of 51°N and east of `2 × (latitude - 50) - 0.3` degrees.

Corrected 2027-01-02: the single edge at 1.6°E was wrong north of 54.9°N, where `best_match` leaves the Met Office further west, so the mask now follows that edge too. The far point may be in the masked east on any day the blend covers: `low-cloud-blend-north-sea-plan.md`.

Most of the south coast's winter horizon points are in there. The hidden days count how many places this leaves out.

**Two smaller differences from the test,** measured on 1 January by the session behind `low-cloud-more-models-plan.md`. Both are accepted, not corrected:

- between ECMWF's three-hour steps the live service draws a curve where the test drew a straight line: 95% of hours within 5 points, 10 at worst, so at most about 2.5 in the blend;
- the live service picks a land cell where the test took the nearest one: different at 3 to 6 of 24 points, depending on the model. Asking for the nearest cell would change today's number too.

Either can move a slot sitting near 60. So the hidden days compare the stored blend with the replay (§6).

## 3. What Claude is told

Letting a slot in while telling Claude "low cloud 85%" would only earn it one star. So for a **rescued slot only**, every low-cloud figure from the sun's side comes from the blend
together:

| Reading | For a rescued slot |
|---|---|
| Horizon cone (113 km) | blend, cone table |
| Beyond the horizon (226 km) | blend, far table |
| Trend towards the event, and so "building" and "clearing" | each hour blended with the cone table; the event hour equals the cone |
| Upwind point, now and at the event | blend, far table (also a single point); if a model is missing, the upwind line is left out |
| Mid and high cloud, the opposite horizon, everything overhead | unchanged |

The far point's low cloud one hour to the dark side is recorded and never sent to Claude; it stays today's number.

If any trend hour is missing a model, the slot is not rescued. The tables were fitted at event hours only, so using them on the hours before is an assumption, to be looked at in the hidden days.

**Every other slot's message is byte for byte what it is now.** Claude's instructions, the message layout, its labels and the output schema do not change at all.

**So the Sky Eval cannot test this.** It scores fixed example skies, which never pass through the blend: it would send exactly today's messages and get today's scores. Running it would spend
money and prove nothing. The gate in `CLAUDE.md` applies to a changed prompt, message or schema, and none changes. In its place: a test that the fixtures' messages are
unchanged, and in the first live days a look at the rescued slots' ratings (§6). If the build finds it must change any wording, it stops and the Sky Eval gate applies.

## 4. The build

**Setting:** `photocast.low-cloud-blend.mode` (`PHOTOCAST_LOW_CLOUD_BLEND_MODE`), read at startup: `off` (default), `record`, `rescue`. An unknown value fails startup.

| Mode | Request | Recorded | Effect |
|---|---|---|---|
| `off` | as today | nothing | none |
| `record` | four models | yes | none |
| `rescue` | four models | yes | rescued slots are rated |

**Request.** Only the batch cycle's own cloud prefetch (`OpenMeteoPrefetcher.cloudBatch`) changes, through a new `OpenMeteoClient` method. The briefing, aurora, overhead and on-demand fetches stay as they
are; an on-demand slot has no blend and so is never rescued. The four-model reply is turned into today's response object from the `best_match` columns, plus one blended low-cloud series, and
the raw members are then dropped. `RecentCloudCache` still hands the briefing today's numbers.

**Never worse than now.** At the first chunk refused as invalid, unreadable, or without `best_match` values, that chunk and **every later one in the cycle** are asked in today's form, with one
warning, and nothing in those cells is rescued. So a retired model costs one wasted chunk a cycle, not a doubled day. The second request keeps the usual pause. Timeouts, server errors and limit refusals (429) are handled as now and
do not switch form. The allowance counter ignores models today; it must weigh these points at 1.2 and the fallback at 1.

**A retry must not undo a rescue.** `BatchRetryService` fetches its cloud on demand, so a rescued slot whose Claude request failed would be read at 85% again and stood down. The retry gets the same four-model prefetch for its
slots. If that has no blend for a slot that was rescued, the retry leaves the slot alone and does not write a stand-down. Admin force-submit (`ForceSubmitBatchService`) stays on today's numbers.

**Recording** (new migration, `forecast_evaluation`, sky rows only, all nullable; carried from the swap to the row in a small record on `AtmosphericData`, because the row is rebuilt from that alone; today's cone
and the flag also go on the disposition): the blended cone and far values after the tables, today's cone value, and whether the slot was, or in `record` mode
would have been, rescued. `solar_low_cloud` keeps meaning "what was used", so in `rescue` mode it holds the blend for a rescued slot. Everything that reads it is listed and checked in the build: cloud verification,
the DTO, the disposition row and its audit counts. Two need a change in B2:

- **Forecast history** explains a star change by a 20-point move in stored low cloud. When one row used the blend and the other did not, it gives no cloud reason.
- **Cloud verification** leaves rescued rows out of today's-forecast figures and counts them on their own line.

**Where the decision sits.** One place, in `ForecastService.fetchWeatherAndTriage` between the readings write and triage, so the scheduled and region-filtered batches share it. It swaps the readings and triage runs as now;
the triage class and `PromptBuilder` are not edited. The upwind point is the one already worked out for the slot; the clock is not read twice. Hot topics and conditions keep their own readings (the two-question rule).

**Tests:** the tables and rounding against Python vectors; each condition in §2 alone; a rescued slot still refused by rain or fog; thin strips at 60 and 80; every figure in §3 swapped together; `off` and `record`
messages identical to today's; `off` request identical; the chunk fallback; a missing model; the migration in CI; the Sky Eval fixtures' messages unchanged.

### Other verdicts keep today's number

The briefing works out its own verdict from today's number and does not change. A star always wins for the place itself. Accepted, and counted in the first live days (§6):

- a region with only one or two rescued ratings can turn from "Stand down" to unrated, because it is no longer wholly ruled out and has too few ratings to judge;
- the neighbour guard can pass over a rescued place as a best pick when places around it are stood down for low cloud. It keeps its star;
- the region's short written summary (a second Claude message) is given the briefing's cloud figure, so it could mention heavy low cloud beside a good verdict.

If any of these is common, it is fixed before the blend stays on for good.

## 5. Steps

| Step | What | Who | Gate |
|---|---|---|---|
| B0 | One small live check from outside production: do all four models answer in one request, does `best_match` equal the Met Office 2 km here, and does 500 points in a minute go through | me | below |
| B1 | Request, parsing, blend, recording; modes `off` and `record` | PR | CI, Codex |
| B2 | Mode `rescue` | PR | CI, Codex |
| B3 | Release, then set `record` for at least 3 full days | owner | §6 |
| B4 | Set `rescue` | owner | §6 |
| B5 | 30 January: score January; leave on or switch off | me | the marks |

**B0 settles the cost before any code.** The free service allows 600 calls a minute. Five requests of 100 points at 1.2 calls are 600, so they go through; at 2 calls a point the fourth is refused, at 4 the second. One request of 20 points, production's size, goes first. All five
going through means the cost claim is right. If it is refused, look again from another address, because this one is shared. **If four models really cost four calls a point, stop:** that is about
10,500 more a day, over the free allowance, and becomes a question of paying.

**B0 result (2027-01-01, 00:13 to 00:25 UTC): passed.** All five requests were accepted, and a sixth, 600 points in 12 seconds.

- Four calls a point is ruled out: that would have been 2,400 against a limit of 600 a minute, a limit production has met before.
- It is not an exact measurement. 600 points at 1.2 is 720, already a little over, and was not refused, so the limit has some slack or the cost is lower. A longer burst meant to find the refusal failed on a bad connection.
  The hidden days remain the real test.
- One reply holds all four models, with every hour filled for four days.
- `best_match` inside it equals today's plain request exactly at all four places compared.

## 6. Marks for the hidden days and the first live days

**Changed 2027-01-01 (owner):** no hidden days first. `rescue` goes on at release and the marks below are read on the first live nights instead; a miss means going back (`low-cloud-blend-all-days-plan.md` §10).

**From `record` to `rescue`,** over at least 3 full days, all of:

- all four models present for at least 95% of today's and tomorrow's slots;
- no cloud request refused for the limit, and no more than 1% of chunks falling back;
- the day's total stays under 9,500 calls, and the blend adds no more than 1,000;
- between 4% and 15% of today's and tomorrow's slots would have been rescued (9% on past days);
- the stored blend and the archive replay of the same slots fall on the same side of 60 at least 90% of the time;
- the thin-strip slots among them are counted and shown.
- the drift rerun's cut-off (step D0 in `low-cloud-blend-all-days-plan.md`) is on `main`, and the switch-on date is written at the top of this plan.

**Reading the tables after the switch.** A rescued row's `solar_low_cloud`, `far_solar_low_cloud`, trend and upwind columns hold the blend. Any export that treats them as today's forecast (`scripts/far-cloud-p1/`, `scripts/canvas-sampling/`,
`scripts/low-cloud-blend/ours_extract.py`, `scripts/measurements/`) must drop rows where `blend_rescue AND solar_low_cloud <> met_solar_low_cloud`, or end before the switch-on date. `slot_atmosphere` keeps today's numbers.

A few days cannot show whether the blend is right about the sky; that is January's job.

**After `rescue`:** at about 3 days, list the rescued slots' ratings beside other slots with the same low-cloud figure. Nearly all at one or two stars would mean Claude is not acting on the change, or the
sky was poor for other reasons: look before going on. Count the three side effects in §4, and read the written summaries of regions with a rescued place. Extra Claude spend is read from the Costs page at the same time; the expectation is up to about 19% more ratings for today and tomorrow.

**January's verdict** (`low-cloud-blend-fresh-days-plan.md` §3, unchanged): rescue passes, it stays; it does not, the mode goes back to `off`. "Not enough data" leaves the choice to the owner. That document says a pass is followed by a
hidden build; building first changes the order only, not a mark, a day or a rule. **Rows from the live app are never used to score January.**

## 7. Risks

- **A wasted trip.** One rescued slot in three to five has low cloud after all. Ratings are spread over 1 to 5, so not each is a recommendation.
- **Summer.** Estimated use reaches 9,500 to 10,200 calls a day with this on. Before May: trim elsewhere, switch off, or pay.
- **A model is retired or renamed** by Open-Meteo: the chunk falls back, nothing is rescued, and the fallback count shows it.
- **Flicker.** A slot rescued in one cycle and refused in the next is retracted by the existing stand-down rules, like any other.
- **Going back:** set the mode to `off` and restart. No data to undo.

## 8. Review record (2026-12-31)

One read-only reviewer against the code. Changed: a retry no longer undoes a rescue; the fallback switches form for the whole cycle instead of paying twice for every chunk; how the recorded numbers reach the row; woods and
bluebells left out; history and cloud verification told the two kinds of number apart; the briefing's own verdict, neighbour guard and written summary named as side effects; B0's arithmetic corrected. Confirmed: the swap reaches triage, the stored
row, Claude's message and the disposition for scheduled batches; no low-cloud line of the message is missing from §3; the Sky Eval fixtures bypass it.
