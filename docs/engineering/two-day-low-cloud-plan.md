# Low cloud two days ahead: why it jumps the next day, and whether we can fix it

**Status:** **the blend PASSED two days ahead**, 2027-01-01 (§11); the cheap fix did not, and there is no average jump at our horizon points. Plan reviewed (§9) and amended before
scoring (§10). **Next:** January's days, on or after 30 January (§6). **Measurement only:** no production code, no Claude spend, no call on production's Open-Meteo allowance.

## 1. Why

The day-by-day table behind "Could PhotoCast look further ahead?" (session of 2026-12-31) showed the forecast's average low
cloud rising from **41% two days ahead to 49% one day ahead**, while ERA5 stayed at 43 to 44%. If that holds at our horizon points, a place can turn
cloudier overnight with no change in the weather, which a reader sees as stars two days out that become a stand-down.

That table is a reason to look, not proof. It is exploratory, its averages are not yet in the repo, and it covers cloud overhead at 20 northern viewpoints from April to December. It used
archived runs on every date, not rated slots, so our "settled days only" rule two days ahead did not cause the rise.

**The likely cause is already in the repo.** Our near-term cloud is the Met Office 2 km model value for value
(`evening-tomorrow-sunset-plan.md` §1), and that model stops about two days ahead. Checked 2026-12-31 on run listings only: every sampled run ends at
**54 hours**. The Met Office 10 km global model reaches 168 hours from its 00 and 12 UTC runs, and 60 from its 06 and 18 UTC runs. Seen from the overnight run, every autumn and winter
sunrise or sunset two days ahead is past the 2 km model's end. So two days out we read one model, and the next day another. Nobody has measured what that does.

**There is also a candidate fix.** An equal blend of four models made 17% fewer wrong low-cloud calls than our number, at our own viewing
geometry, for today and tomorrow (`low-cloud-blend-at-our-places-plan.md` §10). It was never tried further out: "beyond that the Met Office 2 km
model runs out and nothing here applies" (§8 there). With the 10 km model in its place, all four reach three days.

## 2. Questions

1. **Cause.** How much of the T+2 to T+1 change is the change of model, and how much is simply a fresher forecast?
2. **Fix.** Does the blend call low cloud better than today's number two days ahead?
3. **Cheap fix.** If not, does putting the 10 km model on the 2 km model's scale help by itself?

## 3. Data

As `low-cloud-blend-at-our-places-plan.md` §3, reusing `scripts/low-cloud-blend/`: 55 airports, made-up viewpoints whose middle horizon point
is the airport, three points at 113 km, whole-percent mean, production's event hour, and airport reports as truth (broken or overcast
below 1,500 m, or fog). ERA5 is not used: it would favour the coarser model, and no line here may move on it (`all-in-architecture-design.md` §2.1).

| Item | Rule |
|---|---|
| Models | `ukmo_uk_deterministic_2km` (T+1 only), `ukmo_global_deterministic_10km` (new), `dwd_icon_eu_native`, `meteofrance_arpege_europe`, `ecmwf_ifs025` |
| Look | the overnight run as documented: **Durham sunrise minus 255 minutes, on the look's own day** (about 02:10 UTC in early October, 04:15 in late December), for events 1, 2 and 3 days ahead. A fixed 02:50 is shown as a sensitivity. Not the earlier studies' 05:00, which would hand the blend newer runs than production had |
| Run used | newest available 15 minutes before the look whose file covers the event hour, each model for itself. The start time used is reported by model and lead |
| Between steps | **Amended (§10):** Open-Meteo's own curve, a four-point cubic held between 0 and 100, for the 10 km model beyond 54 hours, ECMWF throughout, and the thinned G1. ICON-EU beyond 78 hours is filled linearly, as Open-Meteo does |
| Grid cell | **Amended (§10):** the cell Open-Meteo would answer from, its default land preference, for every model |
| Tuning days | events 9 October to 14 November (10 October three days ahead: ICON-EU's archive begins with the 06 UTC run of 6 October) |
| Test days | events 15 November to 28 December, the last day with reports, scored once |
| Missing | a unit needs every model compared at that lead; anything dropped is counted |

**"Today's number" at T+2 and T+3** is the 10 km model, as Open-Meteo is believed to serve. The scorer asserts that no unit there is covered by the 2 km model. Step 1 checks the belief
with one live request: `best_match` against both models by hour, at four of our points. The same request checks that Open-Meteo fills the 10 km model's three-hour gaps
as we do, by comparing its hourly values with our linear ones from the same run. If either fails, the plan is amended before scoring.

**Extract first.** The archive drops its oldest day daily: most models now start on 28 or 29 September. Deletion should reach the first tuning runs in about a week.
If any are lost, the start of tuning moves to the first complete day, recorded before scoring.

## 4. Question 1: the cause (fixed)

For each airport and event, three cone values: **G2** = 10 km model seen at T+2, **G1** = 10 km model seen at T+1, **U1** = 2 km model seen at T+1.

- Freshness = G1 - G2. Model = U1 - G1. They add up exactly to the jump, U1 - G2.
- From typical arrival times, G2 comes from the 12 UTC run and G1 from the 18 UTC run a day later, so freshness is about 30 hours. U1 comes from the 21 UTC run, so "model" includes 3 hours of freshness.
- Three sensitivities: G1 and U1 from the newest start time both share; G1 thinned to three-hourly steps and filled as G2 is; only event hours that fall on a three-hourly step.
- All days pooled (nothing is tuned here). Bounds: 95%, days resampled in blocks of 5, 2,000 draws, seed 20261231.

Read in this order, first match wins:

| Result | Reading |
|---|---|
| Jump below 0 by its interval | the other way round; both parts reported |
| Jump's interval includes 0, or jump under 3 points | **no average jump.** If either part is 3 points or more in size with its interval clear of 0, the parts cancel, and that is said |
| Model part above 0, and above the freshness part, both by interval | **the model change is the main cause** |
| Freshness part above 0, and above the model part, both by interval | the forecast itself moves; not the model |
| Anything else | mixed |

**The same split and table are applied to the share of slots over 60**, in percentage points, because readers see slots crossing a line, not an average. Both readings are given. Neither decides question 2.

Also shown, unable to change either reading: the share over 80; the observed share of low cloud beside G2, G1 and U1; wrong calls of G1 against U1; and how often a slot is 60 or
less on G2 and over 60 on U1, split by which was right.

## 5. Questions 2 and 3: the fix (fixed)

**The blend:** the equal mean of the 10 km Met Office, ICON-EU, ARPEGE and ECMWF, rounded and averaged as in `cone_common.py`. Nothing is chosen between.

**Its scale:** a rank-match table, built as in the blend plan (`low-cloud-blend-at-our-places-plan.md` §2), from the blend at that lead to **U1**, on tuning days. So a number over 60 is as *common* two days
ahead as the next day. It is not as *reliable*, which is what the "does a promise hold?" table below is for. The 10 km model alone gets its own table the same way; that is the cheap fix.

**Compared with** today's number over 60. The live stand-down line two days ahead is 80, so 60 is not a decision the app makes that day; it is the line the slot meets next day, and readings
below 80 are what Claude rates on. Rule 5 guards the live line.

**The blend passes at T+2** if, on the test days:

1. wrong calls are at least **10% fewer** than today's number at 60, with the one-sided 95% lower bound above zero;
2. fewer than today's number at its own best line (tuning days, blocked as often as observed), lower bound above zero;
3. fewer than the cheap fix, lower bound above zero;
4. no harm shown (no one-sided 95% bound wholly on the wrong side) for wasted trips, missed chances, sunrise or sunset;
5. at the live line of 80, no harm shown in wrong calls, wasted trips or missed chances against today's number at 80. The change in the share stood down is reported, and more than 5 points
   either way needs the owner's decision before any build.

**The cheap fix passes** on rules 1, 4 and 5, and matters only if the blend does not pass. **T+3** is shown with the same figures and has no verdict of its own.
A gain with its lower bound above zero that misses any other rule is **weak**, for either fix: recorded, nothing built. Minimums: 30 test days, 50 airports, 500 blocked units, else inconclusive.

Also shown, unable to change the verdict: **does a promise hold?** Of slots called open two days ahead, the share truly open, and the share still open on the 2 km model next day, for today's
number, the cheap fix and the blend; average error; each model alone; by region; without fog.

**What it can detect.** In Part A a true 12% gain passed about 80% of the time and 10% about half. These days are fewer and forecasts two days out are noisier, so expect no better.

## 6. What each result leads to

| Result | Next |
|---|---|
| Blend passes | January (below), then a build plan beside `low-cloud-blend-rescue-plan.md` |
| Only the cheap fix passes | January, then a small plan |
| Neither, and the model change is the main cause in either reading of §4 | nothing changes in the ratings; the owner decides whether two-day stars should say they are less settled |
| Neither, and it is not | recorded and closed |

Weak or inconclusive counts as "neither". A good result three days ahead alone leads to nothing.

**January:** events 1 to 28 January, scored once, the same five rules, tables and lines frozen from tuning with no refit. Minimums 24 days, 50 airports, 500 blocked units; if short, extended once to
11 February. It is needed because the autumn and winter days have already been looked at for the blend one day ahead, so until then this is a check of carry-over, not fresh proof. January's
airport reports will already have been opened for the one-day marks (`low-cloud-blend-fresh-days-plan.md`); nothing here may be changed after that.

**A build would probably cost few extra Open-Meteo calls:** the rescue plan's four-model request covers the same points, and its reply should already hold the later hours. To be confirmed then.
It would change figures Claude reads two days ahead, so that plan decides how it is tested, Sky Eval included.

## 7. Steps

| Step | What | Needs the owner |
|---|---|---|
| 1 | Extract the five models at three leads; the one live `best_match` check. No scoring | no |
| 2 | Scorer and tests; read by a reviewer; tables and lines frozen from tuning days | no |
| 3 | Question 1, then questions 2 and 3, scored once; written up here | no |
| 4 | Only after a pass: January, on or after 30 January | no |
| 5 | Only after a pass: how many of our own two-day stars became stand-downs, and how many the fix would have changed, from the export saved on 29 December | one command |

Sonnet writes the code, as new `twoday_*.py` files in `scripts/low-cloud-blend/`. The frozen files behind the January marks (`cone_*.py`, `choice.json`) are not edited.

## 8. Limits

- October to December only. The jump in §1 came from April to December and from cloud overhead; it may be smaller or absent at our horizon points in winter. Summer is not tested.
- Production rates two days ahead only in settled or changeable weather, and three only in settled. This test uses every day.
- Airports stand in for the horizon, mostly flat and low. One airport stands for a 58 km wide view.
- It measures whether low cloud blocks the sun, not whether the sky colours.
- The overnight run time is taken from the documents, not from the live scheduler.

## 9. Review record (2026-12-31)

One read-only reviewer, barred from computing any skill or comparing any cloud values. Ten findings, all adopted: January could never have met a 30-day minimum; the look follows sunrise instead of a
fixed 02:50; the 10 km model's 06 and 18 UTC runs stop at 60 hours, so "freshness" is spelled out and tested; §4 now handles a jump the other way, parts that cancel and near-ties, and also reads the share over 60;
a rule at the live line of 80; "as common", not "means the same"; archive dates; the 54-hour limit stated as certain in these months; the starting figures labelled as exploratory; every outcome assigned. Three days ahead lost its own pass mark.

## 10. Amendment (2027-01-01, before any scoring)

The live check of §3 was run on 1 January at Whitby, Derwentwater, Bamburgh and Ribblehead. No forecast had been compared with any report, and no G2, G1 or U1 difference computed.

| Checked | Result |
|---|---|
| `best_match` against both models, by hour | equal to the 2 km model to about its 54-hour end, then equal to the 10 km model on every hour to the end of the reply. §1's cause is how it is served; its size is still unmeasured |
| Three-hour gaps in the 10 km model | our straight line missed by 1.5 to 2.7 points on average and up to 10; Open-Meteo's curve by 0.2, which is rounding |
| Grid cell | at Whitby and Bamburgh the nearest cell is sea and Open-Meteo answers from the land cell beside it. Our nearest cell missed by 11 to 17 points there; its cell matches exactly |

So §3 now follows Open-Meteo on both, for every model, because that is what production receives and what a blend requested from it would receive. A build that read the public archive directly would need the same two rules.
The earlier blend studies used the nearest cell and straight lines. They are not re-scored, and January's one-day marks (`low-cloud-blend-fresh-days-plan.md`) keep their frozen method.

**All five models, same day, before scoring:** 36 varied horizon points each (coastal, sea, high ground), cells and on-step values equal for every model; values between steps within 1 point. That check
showed Open-Meteo fills ICON-EU's low cloud with a straight line, not the curve, so that row was corrected too. Record: `scripts/low-cloud-blend/data-twoday/live_proof.json`.

**Last test day:** 28 December, the plan's words taken literally, not the 27th used by the earlier studies.

**Scorer:** read by a second reviewer, who recomputed tables, lines, counts and every verdict number with separate code on made-up data: no difference. Each pass rule and verdict row is unchanged.

## 11. Result (2027-01-01, scored once)

Code and data were pushed (14809c749) before scoring. Full tables: `scripts/low-cloud-blend/data-twoday/cause.md` and `result.md`. Separate code gave the same wrong-call counts, and a lower bound within 0.1 points.

**Question 1: no average jump.** 8,910 units on 81 days, every unit kept.

| | 10 km, two days ahead | 10 km, one day ahead | 2 km, one day ahead | Jump (95%) |
|---|---|---|---|---|
| Mean low cloud | 52.8 | 51.9 | 53.5 | +0.7 (-3.9 to +5.1) |

The share over 60 does not move either: +0.0 points (-5.6 to +5.3). Neither part is clear of zero, and every sensitivity reads the same. **The 41% to 49% rise in §1 does not appear at our horizon points in October to
December.** It may belong to other months or to cloud overhead. The interval allows a rise of up to 5 points, so a small one is not ruled out.

**The change of model is real, but it shuffles places instead of clouding them over:** 1,431 units went from open to blocked overnight and 1,429 the other way, about a third of all units together. Where a place turned
blocked, the next day's number was right 57% of the time.

**Questions 2 and 3, two days ahead:** 44 test days, 55 airports, 4,756 units.

| | Wrong calls at 60 | Change | Lower bound | Verdict |
|---|---|---|---|---|
| Today's number | 1,441 (30.3%) | | | |
| **Blend** | **1,241 (26.1%)** | **13.9% fewer** | 8.8% | **PASS, all five rules** |
| Cheap fix | 1,453 (30.6%) | 0.8% more | | not passed: more wasted trips |

- At the live line of 80 the blend made 120 fewer wrong calls, with no harm shown. It stood down 3.8 points fewer slots, inside the 5-point limit. Wasted trips there rose by 30, too few to count as harm.
- **Does a promise hold?** Of slots called open two days ahead, 68.6% truly were, against 65.2% now; 72.3% were still open on the next day's number, against 65.1%.
- Better in every region and at both events: 31% to 26% wrong in the north.
- **Three days ahead** (shown only): 19.9% fewer wrong calls, and 65.6% of open calls were truly open against 58.0%.
- Noticed afterwards, so not a test: on the same slots the 2 km number *one* day ahead made 1,310 wrong calls, more than the blend makes *two* days ahead.

**What it means.** The fix is worth having for a different reason from the one that prompted it. Two-day readings are not biased low; they are noisier than they need to be, and averaging four models removes some of that.
More than a quarter of calls are still wrong. This measures low cloud at airports, not stars.

**Next:** January, scored once with these tables and lines. Nothing is built before that.
