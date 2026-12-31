# The low-cloud blend at our own places

**Status:** Part A **passed**, 2026-12-30 (§10). Part B **done**, 2026-12-31 (§11): it supports a hidden run. Plan revised after one adversarial review (§9). Follows `low-cloud-blend-plan.md` §9 (pass) and is its §5 step 1. **Measurement
only:** no production code, no Claude spend, no call on production's Open-Meteo allowance.

## 1. What the first test left open

The blend (equal mean of the Met Office 2 km, ICON-EU, ARPEGE and ECMWF) made 19% fewer wrong low-cloud calls **directly over an airport**. The
app asks something slightly different, so three things need an answer before anyone builds on it:

1. **Does it hold for the way we look?** Production averages three points 113 km towards the sun, 15 degrees apart, and stands a slot down above 60%.
2. **What scale does it speak?** The blend's own line was 47%, not 60%. Our 50, 60 and 80% rules, the thin-strip test and the prompt all read
   today's scale.
3. **What would change at our places?** Which sunrises and sunsets would have been stood down, or let through.

## 2. One decision first: translate the blend into today's scale

Do not move the rules. Pass the blended number through a fixed table that gives it the same spread as today's number, so that "over 60%"
stays as common as it is now but falls on different, better-chosen slots. Every rule, label and prompt sentence then keeps its meaning.

The table is a rank match (quantile map) between the blended cone value and the Met Office cone value, fitted on tuning days (6 October to
14 November), all looks pooled: one entry per whole percent, never decreasing, tied values take their middle rank, results rounded to a whole
percent. The far point (226 km, a single point) gets its own table. Both are frozen before Part A is scored.

Checked on forecasts alone, without observations: the table keeps the overall stand-down share in winter (59.4% against 59.6%). It drifts by up to 5
points for single looks, and thin strips become rarer (10.3% to 6.9%). Both are reported.

## 3. Part A: the app's own rule, at made-up viewpoints (decides)

**Why made-up viewpoints.** Our sunrise points fall mostly in the North Sea, where nobody reports cloud. So work backwards: for each of the 55
airports and each sunrise and sunset, place a viewpoint 113 km away such that its middle horizon point lands on the airport. That uses the app's exact
geometry with a real observation at its centre.

- **Hour:** production's, not the first test's nearest hour: the last whole hour at or before a sunset, the first at or after a sunrise, at the
  viewpoint's own event time. That differs for about two units in three, so airport reports are read again for the new hour.
- **Forecast:** three points at 113 km, whole-number mean as in production. Blocked above 60.
- **Truth:** broken or overcast below 1,500 m, or fog, at the airport, at that hour. Same looks, run-availability rule, dates and split.
- **Compared:** the Met Office cone under the 60% rule, against the blend, translated by §2, under the same rule.
- **The thin-strip exemption is left out of the score** and reported beside it. It exists because light gets under cloud that is there, so an
  airport reporting that cloud cannot say the exemption was wrong.
- **"Met Office", not "production":** `best_match` switches to other models in places, by Open-Meteo's code (east of 1.8°E, and near the south coast). Our
  cone points here are almost all inside its area (0.5% of sunsets are not, all near Lydd); 12% of sunrise far points are not. Those are flagged.

**Pass needs all of, on the test days:**

1. at least **10% fewer** wrong calls than the Met Office cone at 60, with the 95% lower bound above zero (days resampled in blocks of 5);
2. fewer than the Met Office cone at its own line, fitted on tuning days so that it calls blocked as often as blocked was observed, lower bound above
   zero;
3. no harm shown against the Met Office cone at 60, as in the first test: for wasted trips (let through, but blocked), missed chances (stood down, but
   clear), sunrise, sunset, or any look.

A gain that misses any of these is **weak**: recorded, and nothing is built on it. Minimums: 30 test days, 50 airports, 500 blocked units.

**What it can detect,** from the first test's spread: a true gain of 16% passes about 99% of the time, 12% about 80%, 10% about half.

**This is a check of carry-over, not fresh proof.** The test days are the ones the blend already passed on. Nothing is chosen again here: the
blend is fixed and the table has no free setting. Fresh days come from the hidden run (§6).

## 4. Part B: our places (describes, cannot decide)

At every enabled sunrise or sunset place, 6 October onward. Each stored run is replayed **at its own timestamp**, sharing one reading per 0.1 degree
cell as production does. Today's 60% rule is applied to both numbers throughout, because the line was 80% until 16 November; the stored stand-down is not used.

- **How many decisions flip,** by look, event and region: newly stood down, and newly let through. Flag any region whose stand-down share moves by more than
  10 points.
- **Who was right,** for flips whose middle horizon point has an airport within 25 km. Say how few that is.
- **Against "How was it?":** every rated slot, with both numbers. Listed, not scored, if there are fewer than 30.
- **Is the replay really us?** Replayed Met Office cone against the stored `solar_low_cloud`. The earlier study matched only 68% within 20 points, so
  this is reported before any flip is read, and **below 75% within 20 points no flip is reported at all.**
- **Twenty flips to look at:** the largest, by name and date, for the owner to judge from memory or photographs.

Ratings are not re-run: that would cost Claude money, and the question here is the stand-down. Slots also stopped by rain or poor visibility are
counted apart, since a cloud flip would not have changed them.

**From the owner, once:** one read-only export (places, stored runs, ratings; no user ids). It stays out of git; only totals and the twenty flips, which name
places and dates already public in the app, are committed. Ratings appear as totals only.
Stood-down slots do have stored rows with their cloud values; slots skipped before that step have none.

## 5. What it would cost in calls: probably little

Open-Meteo's published server code counts **variables times models**, divided by ten, never less than one call per point
(`ForecastApiResult.calculateQueryWeight`). Our horizon request asks for three variables and is charged as one call. The same three
for four models is twelve, so **1.2 calls**.

| | Calls a day |
|---|---|
| Horizon points now | about 3,500 to 4,000 |
| With four models in the same request | about 700 to 800 more |

That replaces the 3,000 to 24,000 guessed in `low-cloud-blend-plan.md` §5. **By the estimates in `open-meteo-savings-plan.md`**
(about 7,800 calls on a winter day, 8,800 to 9,400 in the summer night-cloud season; no measured day yet) a winter day would reach about 8,600, inside the free
10,000, and a summer day 9,500 to 10,200, which may not fit. A paid plan covers it easily, and commercial use needs one
whatever the count.

**To confirm before relying on it:** one live request that returns all four models at once, and one day's count from a real account. Also known now: our own
counter ignores the number of models and would undercount; asking for several models should rename the fields in the reply, so the parser needs work;
and adding models to the 24-variable request for the place itself would cost 9.6 calls instead of 2.4, so its low cloud needs a separate small request.

## 6. After it

- **Pass:** a plan to record the blended number beside today's for at least three weeks, shown to nobody. That is the fresh-days proof, and it measures
  the real cost. Only then a plan to use it, with the Sky Eval gate. That plan must cover **every** reading of horizon low cloud together: the cone, the far
  point, the trend and its "building" label, the upwind sample, and the briefing's own 40% and 70% lines. Blending the cone alone would make the
  prompt contradict itself.
- **Not a pass:** recorded here and in `claude-cost-ledger.md`. The app stays as it is.

## 7. Steps

| Step | What | Needs the owner |
|---|---|---|
| A1 | Extract the four models at the made-up viewpoints' points. **First, because the source deletes its oldest day daily** | no |
| A2 | Freeze the two tables and the lines; review the scorer; score Part A once | no |
| B1 | One export; extract at our places | **one command** |
| B2 | Part B report | read the twenty flips |

Sonnet writes the code, in `scripts/low-cloud-blend/`, reusing its extraction and airport parser. The first test's files are not edited.

## 8. Limits

- October to December only. Today and tomorrow only: beyond that the Met Office 2 km model runs out and nothing here applies.
- One airport stands for a 58 km wide view towards the sun, so some disagreement is geometry, for both sides alike.
- The first test's candidate came from these same tuning days; its table does too.

## 9. Review record (2026-12-30)

One read-only reviewer, barred from comparing any forecast with an observation. Changed: production's hour instead of the nearest; thin strips taken out of
the score; Part B replayed at real run times under one rule, with a match level below which it says nothing; ties, lines and comparators defined; the cost
claim made less hopeful; the other horizon readings listed for the later plan.

## 10. Part A result (2026-12-30): PASS

Scored once, after the scorer was read and its tests passed. Recomputed with separate code: identical counts. In full:
`scripts/low-cloud-blend/data-cone/result.md`.

43 test days, 55 made-up viewpoints, 11,623 units, blocked 55% of the time.

| | Wrong calls | Share |
|---|---|---|
| Met Office cone, over 60% (today's rule) | 2,952 | 25.4% |
| Met Office cone, its own best line (62) | 2,940 | 25.3% |
| **Blend, translated, over 60%** | **2,445** | **21.0%** |

| Rule | Needed | Result |
|---|---|---|
| 1. Fewer than today's rule | 10%, bound above 0 | 17.2%, lower bound 13.1% |
| 2. Fewer than the Met Office's own line | bound above 0 | 16.8%, lower bound 12.6% |
| 3. No harm in seven checks | none | none; every one improved |

- 217 fewer wasted trips and 290 fewer missed chances. Better in every region, look and event.
- It holds without fog (17.2%) and with the thin-strip exemption on both sides (15.0%, lower bound 10.4%).
- 1,645 decisions flip, about one in seven, and the blend is right on 1,076 (65%). **So about one flip in three makes that decision worse.**

**How it was read.** Sun times and azimuth are production's own (solar-utils), not the first test's. The no-fog line was fitted again on tuning days. The check for
points outside the Met Office's area tested the east and south edges only, and found none; the Channel area named in §3 (0.5% of sunsets, near Lydd) was not
split out. While building this, one of the first test's 55 airports was found to read the ICON cell next door. That is one airport of 55 and one model of four, and
is corrected here; the first result is left as recorded.

**What it does not say.** The days are the ones the first test used, so this shows the gain survives the app's geometry, not that it repeats on fresh days.
Rain, visibility and the stars themselves are untouched. One call in five is still wrong.

## 11. Part B result (2026-12-31)

103,517 stored runs at 264 places, 9 October to 30 December (67 of 83 dates have stored runs in the export). In full:
`scripts/low-cloud-blend/data-ours/report.md`. A slot is a place, date and event, at its last stored run.

- **The replay is really us:** 95% of replayed Met Office values are within 20 points of what was stored (75% needed), 94% on the same side of 60.
- **What would change:** 16% of slots. 2,511 newly let through (9.2%), 1,843 newly stood down (6.7%). The stand-down share goes from 50.5% to 48.1%, and no region
  moves by more than 10 points. About a quarter of the changes come from the replay differing from the stored value, not from the blend.
- **Who was right,** near an airport (6,533 slots, 139 places, only 10 airports, 65 days, mostly sunrise): wrong calls 20.6% for the blend, 25.5% for the replayed Met Office, so
  **18.9% fewer** (lower bound 10.5%). Against the stored value it is 24.1%, which flatters the blend by the replay gap.
- **Rating load:** about 193 slots a day now, plus 37, minus 23: 13 more a day (7%).
- **"How was it?"** 20 ratings: too few. None of the 10 rated 3 or more is stood down now, and the blend would stand down one of them. Of the 10 rated 2 or less, both stand
  down the same four.

**The two kinds of flip are not equally good here** (looked at after the result, so a lead and not a finding):

| Near an airport, against the replayed Met Office | Slots | Days | Low cloud was there |
|---|---|---|---|
| Newly let through | 428 | 39 | 18%: right about four times in five |
| Newly stood down | 449 | 41 | 54%: little better than a coin toss |
| of those, sunrise | 370 | 35 | 51% |

Part A did not show such a gap (68% and 63% right), so it may be these few airports. It matters because a wrong stand-down hides a good morning, and 618 of the newly
stood-down slots had been given 3 or 4 stars by the app. **The hidden run must therefore score two uses, both fixed beforehand:** the blend for every decision, and the blend
only to let through what the Met Office alone would have stood down.
