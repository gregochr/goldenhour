# Would more weather models improve the low-cloud blend?

**Status:** **E was chosen on 2027-01-01** (§13): a 4.0% cut when the blend decides everything, 2.6% in rescue form. It proves nothing yet. Next: M4 and M5, after January's verdict. M1 is in §11, M2 in §12. Plan of 2026-12-31, revised after one adversarial review (§10). **Measurement only:** no production code, no Claude spend, no "How was it?" ratings needed, and no calls on production's
Open-Meteo allowance. Follows `low-cloud-blend-at-our-places-plan.md` (Part A, passed). It changes nothing in `low-cloud-blend-fresh-days-plan.md` or `low-cloud-blend-rescue-plan.md`: their models, table,
marks and dates stand.

**One deadline.** The forecast archive deletes its oldest day daily. The first run needed, 5 October, goes about 8 or 9 January, so step M1 comes first and starts now.

## 1. The question

The blend of four models (Met Office 2 km, ICON-EU, ARPEGE, ECMWF) made 17% fewer wrong low-cloud calls than the Met Office alone, at the app's own geometry. It is still wrong about one time in
five (2,445 of 11,623). Does adding a newer model, or swapping one for a sharper version, cut that further?

**Airport cloud reports are the truth**, as before. They say whether low cloud was there, not whether the sky was beautiful. Stars from readers would take years to answer this; airports give over
11,000 checks in six weeks.

## 2. The models, checked in the archive on 2026-12-31

| Model | Grid, steps | Published after start | Verdict |
|---|---|---|---|
| **DMI HARMONIE** (`dmi_harmonie_arome_europe`) | 2 km, hourly, to 59 h, eight runs a day | about 2 h 45, sometimes over 4 h | **in** |
| **ECMWF AIFS** (`ecmwf_aifs025_single`), ECMWF's AI model | 0.25°, **six-hourly**, four runs a day | usually 5 h 40; one in ten later than 6 h 25 | **in** |
| **ECMWF 9 km** (`ecmwf_ifs`), the model we use now, at full detail | about 9 km, hourly, four runs a day | usually 6 h 33; one in ten later than 7 h 30 | **in**, instead of our 0.25° three-hourly copy, which usually takes 7 h 43 |
| NOAA AIGFS (`ncep_aigfs025`), an AI model from the GFS centre | 0.25°, six-hourly | usually about 4 h 20 | shown only: GFS was the member the first test left out |
| KNMI HARMONIE | 5 km | 2 h 35 | **out: the same model as DMI's.** Six UK and Irish points, two runs: low cloud correlates 0.96 and 0.99. Adding both would count one model twice |
| AROME France HD | 1.3 km, stops at 55.4°N | 2 h 50 to 5 h 15 | out: 18% of our units have a point north of it |
| ICON-D2 | central Europe | 1 h 10 to 2 h 40 | out: it stops at 3.94°W, and about 27% of units have a point west of that (far point included) |
| Google WeatherNext | not in the archive | | out |

AIFS may disappoint: one step every six hours means its value at a sunrise is a line drawn between 06:00 and 12:00, and published work reports larger errors for low cloud than for high. That is what
the test is for.

## 3. The candidates, fixed now

Each is an equal mean, whole percents rounded half up, `(2 × sum + n) // (2 × n)`, tested equal to
`cone_common.blend_point` at four models (that function is fixed at four).

| | Models | Count | Rough call weight a point |
|---|---|---|---|
| **Now** | Met Office, ICON-EU, ARPEGE, ECMWF 0.25° | 4 | 1.2 |
| A | Now, with ECMWF 9 km in place of 0.25° | 4 | 1.2 |
| B | Now + DMI | 5 | 1.5 |
| C | Now + AIFS | 5 | 1.5 |
| D | A + DMI | 5 | 1.5 |
| E | A + DMI + AIFS | 6 | 1.8 |

No fitted weights and no other mixtures. A model trained on so few days would fit the weather of one autumn. Every model scored alone, and "Now + AIGFS", are shown beside these and can decide nothing.

A tests freshness as well as detail: the 9 km files usually arrive over an hour before the copy we use.

**Only A fits the free service.** At 3,500 to 4,000 horizon points a day, each extra model adds about 1,100 calls. Four models are already estimated at about 8,600 on a winter day and 9,500 to 10,200 in
summer. Five would be near 9,700 in winter, over the 9,500 mark set in `low-cloud-blend-rescue-plan.md` §6, and over the free 10,000 in summer. Six is over in both. So B to E mean paying Open-Meteo. These are estimates from published code (`low-cloud-blend-at-our-places-plan.md` §5), not measured.

## 4. Method

Exactly Part A: the 55 airports in `data/stations.csv`, made-up viewpoints, production's hour, three cone points at 113 km, integer mean, the three looks, each model's newest run really available 15 minutes
before the look, blocked above 60, the same reading of airport reports. **When choosing,** a unit counts only if every model in A to E that survives M2 is present, for "Now" too. **In the proof,** only the models
of "Now" and of the chosen candidate must be present. AIGFS never drops a unit.

| Days | Used for |
|---|---|
| 6 October to 14 November (tuning) | each candidate's own translation table onto today's scale, from forecasts alone |
| 15 November to 27 December (choosing) | pick one candidate, or none |
| **1 January to 11 February 2027 (proof)** | score that one candidate against "Now", once |

"Now" keeps its frozen table from `data-cone/choice.json`. The choosing days have been looked at before, for the four-model blend, so nothing they show counts as proof.

**Choosing.**

1. Drop every candidate that makes less than **3% fewer** wrong calls than "Now" on the choosing days, or that makes no fewer in rescue form (below).
2. Hold the best one left at the smallest number of models. Go up one size at a time: the best of that size replaces the holder only if its wrong calls are at most 98% of the **holder's**.
3. A tie goes to the earlier letter. If none is left, **stop: no gain worth its cost was shown.** That is recorded and the 2027 days are not used.

**Judge the use that ships.** The build planned now only lets slots back in. If January allows that use alone, both sides of the proof are scored in **rescue form**: stood down only if the Met Office cone
**and** the blend are over 60. If January allows the blend to decide everything, that form is scored. The other form is shown beside it. Rescue form changes fewer calls, so it is a harder test to pass.

**Proof. Passes only if all hold, for the chosen candidate against "Now":**

1. at least **3% fewer** wrong calls;
2. the one-sided 95% lower bound of that cut is above zero (paired, days resampled in blocks of 5, 2,000 draws, seed 20261230);
3. no harm shown in Part A's seven checks (wasted trips, missed chances, sunrise, sunset, each look), nor in the north of England: no one-sided 95% bound wholly on the worse side.

Fewer than 34 scored days, 50 airports or 500 blocked units is "not enough data": the app keeps what it has. There is no second attempt on these days.

**What it can detect** (rough: scaled from Part A's spread, assuming about 500 calls change; M3 replaces this with a count from the forecasts): a true 5% cut passes the proof about nine times in ten, a true 3%
cut about half the time. Both stages together: about 85% and 25%, before the no-harm checks. A 5% cut is ambitious: on 500 changed calls about 62% must be right. A probably changes fewer than 500, and
rescue form fewer still. So "not shown" will not mean "no better".

## 5. Keeping January honest

- January's marks for the four-model blend are scored **first**, on their own dates, and written down. Nothing here is compared with a 2027 airport report before that.
- If those days are extended to 11 February, this waits for that verdict too.
- The candidate, its table and the scorer are merged **before any 2027 airport report is opened for any purpose**, so by 29 January. January's scoring opens 28 of these 42 days. If the merge is late, the proof days become
  the 42 days that start the day after it.
- If January rejects the four-model blend, or ends as "not enough data", stop and decide afresh.
- Airport reports for the proof are downloaded once, on the first day from 13 February that 50 airports hold 11 February (or the same rule for later days). Not there within a month: "not enough data".

## 6. Shown beside it, deciding nothing

- **Ireland.** The archive also holds reports for Dublin and other Irish airports, which the first tests missed because they read UK files only. Those meeting the same rule on hours of airport reports are scored
  separately, by the same method. They add western skies, where the UK list is thin (Belfast City and Aldergrove are already in it). They do not stand in for a Lakes sunset: Dublin is about 240 km from the
  northern Lakes, near the app's 226 km far point, not the 113 km points scored here.
- By look, event and region; without fog; with the thin-strip exemption.
- How often the models disagree, and how often the call is then wrong: a possible confidence signal, for its own plan.
- No airport in the list stands in the Lakes or the Pennines. Nothing here says how any model does with cloud on the fells.

## 7. Steps

| Step | What | When | Needs the owner |
|---|---|---|---|
| M1 | Extract the new models at Part A's points, 5 October to 27 December, and the Irish airports' points for all models. Prove each new grid against a second source. No scoring | **start now, by 6 January** | no |
| M2 | One live request from outside production: do the public API's names for these models return low cloud, together, for T+0 and T+1? Does it use the same cell, and the same values **between** AIFS's six-hour steps, as our replay? Copy its method if not. A model it does not serve leaves §3 | before M3 | no |
| M3 | Scorer and tests, reviewed and merged; then choose on the choosing days. Record the result here | **merged by 29 January** | no |
| M4 | Collect 1 January to 11 February; report counts only | from 13 February | no |
| M5 | Score once; write the result here and in `claude-cost-ledger.md` | after January's verdict | no |

Sonnet writes the code, in new files under `scripts/low-cloud-blend/` with results in `data-more/`. Existing scripts and their data are not edited. Tests run offline.

**Traps already seen.** ECMWF 9 km files are about 600 MB each: read only the ranges needed, with few workers, and prove it on one run first (`cone_extract.py` downloads whole files). Fetch the oldest days first, for
every model. It sits on a reduced Gaussian grid (one row of 6,599,680 points), so its cell positions must be worked out and proved. DMI is on a Lambert grid; its corners reproduce to a metre.
Take times from each file, and availability from `created_at` or the file's own stamp if later. Some runs are missing. On 31 December the API refused M2's question ("daily limit exceeded" on this shared
address): its earlier reply for one AIFS name was all nulls, so do not assume it is served.

## 8. If it passes

A separate plan puts the candidate into the build in `low-cloud-blend-rescue-plan.md`, hidden first. It needs its own table, a real count of calls and, for five or six models, probably a paid Open-Meteo plan.
Until then the four-model blend goes ahead as planned.

## 9. Limits

- October to mid-February only. Summer low cloud and sea fret are not tested.
- One airport stands for a view 58 km wide, equally for every candidate.
- DMI, ECMWF and the rest share many of the same observations, so their errors overlap. That limits what any blend can gain.
- Today and tomorrow only.

## 10. Review record (2026-12-31)

One read-only reviewer, barred from comparing any forecast with a report. Changed: judged in the form that ships; the merge moved before anyone opens a 2027 report; which models can drop a unit; the choosing rule made
step by step; chances of passing given for both stages; five models shown to break the free allowance; publishing times measured, not sampled; whole-file downloads of the 9 km model ruled out; the API's in-between values
checked for AIFS; Dublin's distance corrected. Confirmed: the quoted Part A figures, the dates, and that no needed run of the new models is missing since 2 October. Not checked by the reviewer: the KNMI and DMI match.

## 11. M1 result (2026-12-31)

Forecasts only; no forecast was compared with any airport report. Counts are of units (station, date, event, look) with all of a model's four points. Runs needed for 6 October to 27 December start on 5 October.

| | Units | Model | Afternoon | Evening | Overnight |
|---|---|---|---|---|---|
| 55 airports | 22,825 | DMI, AIFS, ECMWF 9 km, AIGFS (each) | 4,565 of 4,565 | 9,130 of 9,130 | 9,130 of 9,130 |
| Irish airports | 830 | every model except ICON-EU | 166 of 166 | 332 of 332 | 332 of 332 |
| Irish airports | 830 | ICON-EU | 166 of 166 | 328 of 332 | 328 of 332 |

- The 8 missing ICON-EU units are 6 October, with no run available: the same gap as Part A.
- Every run a unit chose was fetched: none failed, none is left.
- Irish stations meeting the rule: **2 of 7** with airport reports (Dublin and Casement, about 18 km apart, so in effect one place; hours counted to 27 December, as in `data/obs_stats.json`).
- No point of any model is off its grid.
- Grids: ECMWF 9 km and DMI (and AIFS, AIGFS) agree with a second source on temperature and pressure, and better than every shifted or flipped control except small DMI shifts on pressure, which is too smooth to separate 6 km. Figures in `data-more/grid_proofs.json`.
- Part A's own values for the four current models, at 40 sampled units, are reproduced exactly by the new read path (636 of 636 values).

**For M2.** The replay takes the nearest cell. Open-Meteo's source (`GaussianGrid.swift`) can instead pick a neighbour by terrain height or for the sea, and measures distance in plain degrees (copied here; it differs from great-circle nearest at 5 of 200 sampled points).

## 12. M2 result (2027-01-01) and what the scorer fixes

**All four new models are served**, in one reply with the current four, with low cloud for today and tomorrow and no blanks (24 cone points, 48 hours each). No candidate leaves §3.

| Against the newest archived run, future hours | Result |
|---|---|
| On each model's own steps, `cell_selection=nearest` | DMI, ECMWF 9 km, AIFS and AIGFS: every value equal |
| Between AIFS's six-hour steps | a cubic Hermite curve: 960 of 960 values equal. A straight line, which M1 used, matches 37%, worst 10 points |
| Between AIGFS's steps | the same curve: 93% equal, worst 6 points (shown only) |
| Between steps of ECMWF 0.25°, which "Now" uses | the same curve: 768 of 768 equal; a straight line 36%, worst 10 points |
| Default cell, which the app uses | not always the nearest: different at 3 (ICON-EU), 5 (ARPEGE) and 6 (ECMWF 0.25°) of 24 points |

- **Changed:** AIFS and AIGFS are refilled with that curve, from the saved downloads. AIFS moves by 2.4 points on average, 11 at most.
- **Not changed:** "Now" keeps Part A's frozen method, a straight line between ECMWF's three-hour steps, and B and C share it. A, D and E use the hourly ECMWF, which needs no filling in. So a small part of any gain for those
  three could come from that line (at most about 2.5 points in the blend), not from the sharper model.
- **Not changed:** every model is read at its nearest cell. The live blend will use the default cell. `low-cloud-blend-rescue-plan.md` carries its own mark for that difference.
- The live blend also leaves out points where `best_match` is not the Met Office's 2 km model (south of 50.0°N, east of about 1.6°E, and a corner between).

**Changed calls, from forecasts alone** (11,825 units on the choosing days, before missing reports; `data-more/power.json`). This replaces §4's guess of about 500:

| Candidate | Changed, blend decides | Changed, rescue form |
|---|---|---|
| A | 240 | 130 |
| B | 613 | 323 |
| C | 332 | 157 |
| D | 659 | 354 |
| E | 594 | 326 |

To make 3% fewer wrong calls (about 73), A needs about 65% of its changed calls to be right, C about 61%, and B, D and E about 56%. A is the only one that fits the free service, and it has the steepest climb.

**Readings of §4 and §6 that the scorer fixes**, written before any candidate was scored: the 3% and 98% steps compare wrong calls with the blend deciding, and rescue form only drops candidates; models shown on the side get
their own tables; "disagreement" is the spread between the four current cones; a scored day is a date with at least one scored unit; and the proof takes only the form January allows.

## 13. The choice (2027-01-01)

Run once, on the merged scorer (`53accfca5`). Full output: `data-more/choice.md`; frozen candidate and table: `data-more/choice.json`. 43 days, 55 airports, 11,623 units, 6,375 blocked. "Now" makes 2,445 wrong calls, the
same as Part A published.

| | Models | Wrong calls | Fewer than Now | Wrong, rescue form | Fewer than Now | |
|---|---|---|---|---|---|---|
| Now | 4 | 2,445 | | 2,647 | | |
| A: ECMWF 9 km for 0.25° | 4 | 2,452 | -0.3% | 2,648 | 0.0% | dropped |
| B: + DMI | 5 | 2,413 | 1.3% | 2,624 | 0.9% | dropped |
| C: + AIFS | 5 | 2,384 | 2.5% | 2,620 | 1.0% | dropped |
| D: A + DMI | 5 | 2,412 | 1.3% | 2,610 | 1.4% | dropped |
| **E: A + DMI + AIFS** | 6 | **2,347** | **4.0%** | **2,578** | **2.6%** | **chosen** |

**What it says**

- E is the only candidate to clear the 3% bar. It is wrong 20.2% of the time, against 21.0% for "Now": about one call in 120.
- **The sharper ECMWF gains nothing** (A). It was the only candidate that fits the free service, so no free improvement was found.
- AIFS is the most useful single addition (C), although alone it is no better than the ECMWF model we use.
- No model alone comes near the blend: the best is ECMWF 0.25°, at 2,669.
- NOAA's AIGFS makes the blend worse.

**How sure** (worked out after the choice, outside the scorer, deciding nothing; days resampled in blocks of 5): with the blend deciding, the cut is 4.0%, one-sided 95% bounds 1.6% and 6.2%. In rescue form it is 2.6%, bounds 1.5% and 3.8%.

**Expect the proof to be hard, above all in rescue form.** E was the best of five on these days, so its true gain is probably a little smaller than it looks. The proof needs 3%, and in rescue form E made only 2.6% here:
about a quarter of the resampled periods reached 3%. Rescue form is what is being built first, and it decides if January allows that use alone. The mark is not moved.

**Cost.** Six models are over Open-Meteo's free allowance all year by §3's estimate, so E would need a paid plan. That is the owner's decision, and only if the proof passes.

**Ireland**, scored apart: 430 units at two neighbouring airports, 86 wrong for E and 85 for "Now". No gain shown, and far too few to say more.

**Do not edit** `more_score.py`, `cone_score.py`, `blend_score.py`, `cone_common.py`, `data-cone/` or `data-more/tables.json` before the proof: their hashes are frozen in `choice.json` and the proof refuses if any changes.
