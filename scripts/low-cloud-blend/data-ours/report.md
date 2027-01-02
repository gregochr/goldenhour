# The blend at our own places: Part B result

103517 stored runs, 27471 slots (place, date, sunrise or sunset), 264 places, 2026-10-09 to 2026-12-30 (67 dates have stored runs, out of 83). Describes; it cannot decide.

Points come from each place's own exact coordinates. Production shares one reading per 0.1 degree cell, at the first coordinate seen, and that order is not stored.

## 1. Match check: is the replay really us?

Replayed Met Office value against the value production stored.

### Cone (113 km): every variant, all rows

| variant | n | within 5 | within 10 | within 20 | mean abs diff | same side of 60 |
|---|---|---|---|---|---|---|
| margin 15 min, with hourly runs | 102994 | 67.8% | 82.7% | 95.1% | 5.2 | 93.8% |
| margin 15 min, without hourly runs | 102994 | 63.3% | 78.9% | 92.9% | 6.2 | 92.6% |
| margin 45 min, with hourly runs | 102994 | 58.6% | 75.0% | 90.6% | 7.3 | 91.4% |
| margin 45 min, without hourly runs | 102994 | 56.8% | 73.1% | 89.2% | 7.8 | 90.7% |
| margin 75 min, with hourly runs | 102994 | 56.2% | 72.7% | 89.1% | 8.0 | 90.7% |
| margin 75 min, without hourly runs | 102994 | 54.1% | 70.6% | 87.6% | 8.5 | 90.0% |

### Cone (113 km): by run hour and lead, chosen variant

| group | n | within 5 | within 10 | within 20 | mean abs diff | same side of 60 |
|---|---|---|---|---|---|---|
| all | 102994 | 67.8% | 82.7% | 95.1% | 5.2 | 93.8% |
| afternoon, lead 0 | 12215 | 68.5% | 83.2% | 95.2% | 5.1 | 93.8% |
| afternoon, lead 1 | 16865 | 70.1% | 85.3% | 96.1% | 4.8 | 94.1% |
| overnight, lead 0 | 27118 | 64.5% | 79.9% | 93.7% | 5.9 | 93.2% |
| overnight, lead 1 | 27002 | 65.7% | 81.1% | 94.6% | 5.6 | 93.3% |
| evening, lead 1 | 19794 | 73.0% | 86.2% | 96.7% | 4.3 | 94.9% |

### Far point (226 km): every variant, all rows

| variant | n | within 5 | within 10 | within 20 | mean abs diff | same side of 60 |
|---|---|---|---|---|---|---|
| margin 15 min, with hourly runs | 102948 | 68.3% | 76.8% | 86.2% | 8.3 | 91.1% |
| margin 15 min, without hourly runs | 102948 | 63.6% | 72.8% | 83.3% | 9.7 | 89.7% |
| margin 45 min, with hourly runs | 102948 | 58.4% | 68.4% | 80.1% | 11.4 | 87.8% |
| margin 45 min, without hourly runs | 102948 | 56.9% | 66.9% | 78.9% | 12.1 | 87.3% |
| margin 75 min, with hourly runs | 102948 | 56.1% | 66.2% | 78.3% | 12.4 | 86.8% |
| margin 75 min, without hourly runs | 102948 | 54.3% | 64.5% | 76.8% | 13.2 | 86.1% |

### Far point (226 km): by run hour and lead, chosen variant

| group | n | within 5 | within 10 | within 20 | mean abs diff | same side of 60 |
|---|---|---|---|---|---|---|
| all | 102948 | 68.3% | 76.8% | 86.2% | 8.3 | 91.1% |
| afternoon, lead 0 | 12201 | 67.5% | 77.1% | 87.5% | 7.7 | 92.2% |
| afternoon, lead 1 | 16846 | 67.4% | 76.4% | 86.3% | 8.4 | 90.7% |
| overnight, lead 0 | 27117 | 67.5% | 75.9% | 85.4% | 8.5 | 90.5% |
| overnight, lead 1 | 26997 | 64.8% | 73.9% | 83.9% | 9.5 | 90.1% |
| evening, lead 1 | 19787 | 75.3% | 82.3% | 89.5% | 6.4 | 93.1% |

### Within 20 points by run hour and lead, every variant (cone)

| variant | afternoon, lead 0 | afternoon, lead 1 | overnight, lead 0 | overnight, lead 1 | evening, lead 1 |
|---|---|---|---|---|---|
| margin 15 min, with hourly runs | 95.2% | 96.1% | 93.7% | 94.6% | 96.7% |
| margin 15 min, without hourly runs | 86.0% | 96.1% | 90.1% | 94.4% | 96.3% |
| margin 45 min, with hourly runs | 89.0% | 93.3% | 87.7% | 90.4% | 93.7% |
| margin 45 min, without hourly runs | 84.5% | 93.3% | 84.8% | 90.1% | 93.7% |
| margin 75 min, with hourly runs | 87.2% | 93.3% | 85.5% | 87.5% | 93.7% |
| margin 75 min, without hourly runs | 84.5% | 93.3% | 83.6% | 87.5% | 90.4% |

Chosen: **margin 15 min, with hourly runs**, the best overall share within 20 points (95.1%; floor 75.0%). The choice sees no airport report and no rating. It is the smallest margin tried.

## 2. How many decisions flip (6a)

Both sides are judged at over 60. "Now" is the stored value. A slot is its last stored run.
Rows left out (no stored or replayed value): 523.

### Per slot

| group | units | stood down now | blend | newly stood down | newly let through |
|---|---|---|---|---|---|
| all | 27335 | 50.5% | 48.1% | 1843 (6.7%) | 2511 (9.2%) |
| afternoon | 12308 | 54.2% | 49.6% | 658 (5.3%) | 1230 (10.0%) |
| overnight | 14919 | 47.3% | 46.7% | 1177 (7.9%) | 1261 (8.5%) |
| evening | 108 | 64.8% | 53.7% | 8 (7.4%) | 20 (18.5%) |
| sunrise | 15100 | 47.7% | 46.9% | 1192 (7.9%) | 1319 (8.7%) |
| sunset | 12235 | 53.9% | 49.5% | 651 (5.3%) | 1192 (9.7%) |
| North York Moors & Coast | 3665 | 55.8% | 53.1% | 299 (8.2%) | 398 (10.9%) |
| Northumberland & Tyneside | 9598 | 49.3% | 48.1% | 676 (7.0%) | 795 (8.3%) |
| The Lake District | 7079 | 50.8% | 47.3% | 379 (5.4%) | 625 (8.8%) |
| The Yorkshire Dales | 6993 | 49.0% | 46.1% | 489 (7.0%) | 693 (9.9%) |

### Per slot, thin-strip exemption on both sides

| group | units | stood down now | blend | newly stood down | newly let through |
|---|---|---|---|---|---|
| all | 27321 | 45.0% | 43.6% | 1969 (7.2%) | 2363 (8.6%) |
| afternoon | 12294 | 48.3% | 44.2% | 701 (5.7%) | 1208 (9.8%) |
| overnight | 14919 | 42.2% | 43.1% | 1259 (8.4%) | 1130 (7.6%) |
| evening | 108 | 63.9% | 49.1% | 9 (8.3%) | 25 (23.1%) |
| sunrise | 15100 | 42.7% | 43.2% | 1275 (8.4%) | 1200 (7.9%) |
| sunset | 12221 | 47.9% | 44.1% | 694 (5.7%) | 1163 (9.5%) |
| North York Moors & Coast | 3664 | 50.2% | 48.0% | 331 (9.0%) | 413 (11.3%) |
| Northumberland & Tyneside | 9586 | 44.1% | 44.7% | 769 (8.0%) | 707 (7.4%) |
| The Lake District | 7079 | 44.1% | 42.2% | 356 (5.0%) | 495 (7.0%) |
| The Yorkshire Dales | 6992 | 44.5% | 41.2% | 513 (7.3%) | 748 (10.7%) |

### Per stored run

| group | units | stood down now | blend | newly stood down | newly let through |
|---|---|---|---|---|---|
| all | 102994 | 49.8% | 50.0% | 8559 (8.3%) | 8298 (8.1%) |
| afternoon | 29080 | 59.4% | 56.2% | 2015 (6.9%) | 2949 (10.1%) |
| overnight | 54120 | 45.6% | 46.3% | 4532 (8.4%) | 4149 (7.7%) |
| evening | 19794 | 47.0% | 51.1% | 2012 (10.2%) | 1200 (6.1%) |
| sunrise | 51200 | 45.2% | 48.7% | 5618 (11.0%) | 3844 (7.5%) |
| sunset | 51794 | 54.3% | 51.4% | 2941 (5.7%) | 4454 (8.6%) |
| North York Moors & Coast | 13833 | 53.0% | 55.5% | 1278 (9.2%) | 931 (6.7%) |
| Northumberland & Tyneside | 35318 | 49.0% | 50.1% | 3006 (8.5%) | 2600 (7.4%) |
| The Lake District | 26883 | 51.1% | 50.0% | 1912 (7.1%) | 2212 (8.2%) |
| The Yorkshire Dales | 26960 | 47.9% | 47.2% | 2363 (8.8%) | 2555 (9.5%) |

### Per stored run, thin-strip exemption on both sides

| group | units | stood down now | blend | newly stood down | newly let through |
|---|---|---|---|---|---|
| all | 102948 | 44.3% | 45.5% | 9080 (8.8%) | 7825 (7.6%) |
| afternoon | 29047 | 54.0% | 51.5% | 2228 (7.7%) | 2936 (10.1%) |
| overnight | 54114 | 39.9% | 41.8% | 4761 (8.8%) | 3765 (7.0%) |
| evening | 19787 | 41.9% | 46.8% | 2091 (10.6%) | 1124 (5.7%) |
| sunrise | 51197 | 40.0% | 45.0% | 5947 (11.6%) | 3407 (6.7%) |
| sunset | 51751 | 48.5% | 46.0% | 3133 (6.1%) | 4418 (8.5%) |
| North York Moors & Coast | 13830 | 48.3% | 50.7% | 1313 (9.5%) | 984 (7.1%) |
| Northumberland & Tyneside | 35286 | 44.0% | 46.6% | 3260 (9.2%) | 2337 (6.6%) |
| The Lake District | 26881 | 44.1% | 44.3% | 2038 (7.6%) | 1986 (7.4%) |
| The Yorkshire Dales | 26951 | 42.8% | 42.6% | 2469 (9.2%) | 2518 (9.3%) |

Places sit close together, so count days: flips come from 67 of 67 days (newly stood down on 58, let through on 57); the 10 busiest days hold 31.2% of them.

Check, with the replayed Met Office as "now" (per slot, then per run):

| unit | units | stood down now | blend | newly stood down | newly let through |
|---|---|---|---|---|---|
| slot | 27471 | 49.8% | 47.9% | 1814 (6.6%) | 2310 (8.4%) |
| run | 103517 | 49.6% | 50.0% | 8381 (8.1%) | 7960 (7.7%) |

## 3. Would the let-through ones really change? (6b)

Of 2511 slots let through, 59 were stored as stopped by low visibility or rain, so would not have changed. By stored reason: HIGH_CLOUD 1009, LOW_VISIBILITY 29, PRECIPITATION 30, none 1443.
Only the first reason is stored, so a row stored as HIGH_CLOUD may hide rain or poor visibility. "none" includes rows kept under the old 80% line (until 16 November).

**How much of this is the blend, and how much the replay?** A flip against the stored value can come from the replayed Met Office already disagreeing with it. That is so for 1069 of 4354 slot flips (24.6%); the other 3285 need the other models. Among the twenty below it is 6 of 20: picking the largest changes also picks the places where the replay is furthest from what was stored.

## 4. Stars at stake and rating load (6c)

Newly stood down: 1843 slots, 1563 with a stored star rating. Stars: 1 stars 56, 2 stars 889, 3 stars 533, 4 stars 85.
Newly let through: 2511 slots; 2452 not stopped by rain or visibility (1009 of them have no stored rating).
Slots to rate per day under today's 60% rule, over 67 days: 192.6 now; plus 36.6, minus 23.3, net +13.3.

## 5. Who was right, near an airport (6d)

Middle horizon point within 25 km of a station: 6817 slots; with a usable report: 6533 (139 places, 10 stations, 65 days; flips on 60 days). These days overlap the earlier test.

All covered slots:

| group | units | blocked | blend right | now right |
|---|---|---|---|---|
| all | 6533 | 44.0% | 5184 (79.4%) | 4755 (72.8%) |
| sunrise | 5837 | 42.5% | 4660 (79.8%) | 4300 (73.7%) |
| sunset | 696 | 56.3% | 524 (75.3%) | 455 (65.4%) |

Flipped slots only:

| group | units | blocked | blend right | now right |
|---|---|---|---|---|
| all | 975 | 37.8% | 702 (72.0%) | 273 (28.0%) |
| sunrise | 826 | 35.5% | 593 (71.8%) | 233 (28.2%) |
| sunset | 149 | 51.0% | 109 (73.2%) | 40 (26.8%) |

Wrong calls, blend 1349 against now 1778: 24.1% fewer (one-sided 95% lower bound 15.6%; days resampled in blocks of 5).

The same airports with the replayed Met Office as "now", which takes the replay gap out:

| group | units | blocked | blend right | now right |
|---|---|---|---|---|
| covered, all | 6533 | 44.0% | 5184 (79.4%) | 4869 (74.5%) |
| covered, sunrise | 5837 | 42.5% | 4660 (79.8%) | 4409 (75.5%) |
| covered, sunset | 696 | 56.3% | 524 (75.3%) | 460 (66.1%) |
| flipped, all | 877 | 36.5% | 596 (68.0%) | 281 (32.0%) |
| flipped, sunrise | 751 | 34.1% | 501 (66.7%) | 250 (33.3%) |
| flipped, sunset | 126 | 50.8% | 95 (75.4%) | 31 (24.6%) |

Wrong calls, blend 1349 against replayed Met Office 1664: 18.9% fewer (one-sided 95% lower bound 10.5%; days resampled in blocks of 5).

## 6. Twenty flips to look at (6e)

Largest change at the last run, at most one per date, event and region.

| place | date | event | look | now % | blend % | new outcome | stored |
|---|---|---|---|---|---|---|---|
| Latrigg | 2026-10-16 | sunset | afternoon | 88 | 20 | let through | HIGH_CLOUD |
| Brothers Water | 2026-10-22 | sunrise | overnight | 87 | 11 | let through | HIGH_CLOUD |
| Staithes | 2026-10-30 | sunrise | overnight | 1 | 81 | stood down | 3 stars |
| Wharton Park | 2026-10-30 | sunrise | overnight | 0 | 84 | stood down | 2 stars |
| South Gare & Paddy's Hole | 2026-10-31 | sunrise | overnight | 8 | 88 | stood down | LOW_VISIBILITY |
| Tynemouth | 2026-10-31 | sunrise | overnight | 1 | 90 | stood down | LOW_VISIBILITY |
| Burnsall | 2026-11-01 | sunrise | overnight | 3 | 81 | stood down | 2 stars |
| Malham Tarn | 2026-11-03 | sunrise | overnight | 0 | 69 | stood down | 3 stars |
| Collywell Bay | 2026-11-03 | sunset | afternoon | 1 | 66 | stood down | 2 stars |
| Tynemouth | 2026-11-06 | sunrise | overnight | 5 | 84 | stood down | 4 stars |
| Hartlepool Headland | 2026-11-13 | sunset | afternoon | 16 | 83 | stood down | 3 stars |
| Irthing Gorge | 2026-11-14 | sunrise | evening | 93 | 25 | let through | HIGH_CLOUD |
| Holme Wood, Loweswater | 2026-11-16 | sunrise | afternoon | 98 | 32 | let through | HIGH_CLOUD |
| Lambley Viaduct | 2026-11-19 | sunset | afternoon | 6 | 75 | stood down | 4 stars |
| Beadnell | 2026-11-29 | sunrise | overnight | 69 | 3 | let through | 3 stars |
| Cambois Beach | 2026-12-02 | sunrise | overnight | 85 | 7 | let through | HIGH_CLOUD |
| Low Wood, Wasdale | 2026-12-02 | sunrise | overnight | 98 | 21 | let through | HIGH_CLOUD |
| Black Hole | 2026-12-04 | sunset | afternoon | 2 | 67 | stood down | LOW_VISIBILITY |
| Bolton Abbey | 2026-12-20 | sunrise | overnight | 4 | 79 | stood down | 3 stars |
| Crummock Water | 2026-12-24 | sunrise | overnight | 1 | 72 | stood down | 4 stars |

## 7. Against "How was it?" (6f, totals only)

20 ratings, 0 without a replayed slot. Too few to score.

| reader rating | slots | stood down now | blend would | newly stood down | newly let through |
|---|---|---|---|---|---|
| rated 3 or more | 10 | 0 | 1 | 1 | 0 |
| rated 2 or less | 10 | 4 | 4 | 0 | 0 |
