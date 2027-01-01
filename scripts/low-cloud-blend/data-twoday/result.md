# Low cloud two days ahead: questions 2 and 3

Test days 2026-11-15 to 2026-12-28. Bootstrap 2000 draws of 5-day blocks, seed 20261231.

**Blend: PASS. Cheap fix: NOT PASSED.**

Next (plan section 6): the blend passes: January, then a build plan beside low-cloud-blend-rescue-plan.md.

## Two days ahead (T+2): the verdict

- Dropped units: 4840 units; 0 dropped for a missing model (glob 0, icon 0, arpege 0, ecmwf 0); 84 for no usable report; 4756 scored, 0 of them without the 2 km model (left out of the promise's next-day column only).

### The rules

Days 44, airports 55, units 4756, blocked units 2595.

#### Blend (on the 2 km scale): **PASS**

- Rule 1 (met): 1241 wrong calls against 1441 for today's number at 60 (13.9% fewer, needs 10.0%; 95% lower bound 8.8%).
- Rule 2 (met): against today's number at its own line, 1444 (14.1% fewer; lower bound 9.1%).
- Rule 3 (met): against the cheap fix, 1453 (14.6% fewer; lower bound 9.3%).
- Rule 4 (met): harm against today's number at 60.
- Rule 5 (met): harm at the live line of 80. Share stood down changes by -3.78 points.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) at 60 | -45 | -196 | no |
| missed chances (stood down, clear) at 60 | -155 | -304 | no |
| sunrise at 60 | -84 | -123 | no |
| sunset at 60 | -116 | -180 | no |
| wrong calls at 80 | -120 | -293 | no |
| wasted trips (let through, blocked) at 80 | 30 | -219 | no |
| missed chances (stood down, clear) at 80 | -150 | -286 | no |

#### Cheap fix (10 km on the 2 km scale): **NOT PASSED**

- Rule 1 (NOT met): 1453 wrong calls against 1441 for today's number at 60 (-0.8% fewer, needs 10.0%; 95% lower bound -2.2%).
- Rule 4 (NOT met): harm against today's number at 60.
- Rule 5 (NOT met): harm at the live line of 80. Share stood down changes by -2.44 points.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) at 60 | 62 | 50 | YES |
| missed chances (stood down, clear) at 60 | -50 | -66 | no |
| sunrise at 60 | -5 | -15 | no |
| sunset at 60 | 17 | 5 | YES |
| wrong calls at 80 | 40 | 9 | YES |
| wasted trips (let through, blocked) at 80 | 78 | 57 | YES |
| missed chances (stood down, clear) at 80 | -38 | -52 | no |

### Shown, unable to change the verdict

### Does a promise hold?

| Number | Called open | Truly open | With the 2 km model next day | Still open on it | Average error |
|---|---|---|---|---|---|
| today's number (10 km) | 2362 | 65.2% | 2362 | 65.1% | 33.9 |
| cheap fix (10 km on the 2 km scale) | 2474 | 64.3% | 2474 | 64.1% | 34.4 |
| blend (on the 2 km scale) | 2472 | 68.6% | 2472 | 72.3% | 31.6 |

### Each model alone, as it is

| Model | Wrong at 60 | Own line (tuning) | Wrong at it | Average error |
|---|---|---|---|---|
| glob | 30.3% | 57 | 30.4% | 33.9 |
| icon | 29.8% | 62 | 29.9% | 36.9 |
| arpege | 33.7% | 27 | 32.1% | 34.6 |
| ecmwf | 31.1% | 44 | 29.6% | 33.1 |

### By region

| Group | Units | Blocked | Today wrong | Cheap wrong | Blend wrong |
|---|---|---|---|---|---|
| scotland_ni | 1031 | 46.2% | 29.0% | 28.9% | 24.6% |
| north | 1227 | 55.3% | 30.9% | 31.5% | 26.4% |
| south_west | 478 | 65.5% | 32.0% | 32.2% | 29.3% |
| south_east | 2020 | 55.8% | 30.2% | 30.4% | 25.9% |

### By event

| Group | Units | Blocked | Today wrong | Cheap wrong | Blend wrong |
|---|---|---|---|---|---|
| sunrise | 2380 | 54.1% | 29.5% | 29.3% | 26.0% |
| sunset | 2376 | 55.1% | 31.1% | 31.8% | 26.2% |

### Without fog

Days 44, airports 55, units 4744, blocked units 2568.

#### Blend (on the 2 km scale) (no verdict)

- Rule 1 (met): 1232 wrong calls against 1427 for today's number at 60 (13.7% fewer, needs 10.0%; 95% lower bound 8.6%).
- Rule 2 (met): against today's number at its own line, 1433 (14.0% fewer; lower bound 9.1%).
- Rule 3 (met): against the cheap fix, 1439 (14.4% fewer; lower bound 9.0%).
- Rule 4 (met): harm against today's number at 60.
- Rule 5 (met): harm at the live line of 80. Share stood down changes by -3.82 points.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) at 60 | -41 | -188 | no |
| missed chances (stood down, clear) at 60 | -154 | -304 | no |
| sunrise at 60 | -81 | -122 | no |
| sunset at 60 | -114 | -177 | no |
| wrong calls at 80 | -119 | -290 | no |
| wasted trips (let through, blocked) at 80 | 31 | -218 | no |
| missed chances (stood down, clear) at 80 | -150 | -286 | no |

#### Cheap fix (10 km on the 2 km scale) (no verdict)

- Rule 1 (NOT met): 1439 wrong calls against 1427 for today's number at 60 (-0.8% fewer, needs 10.0%; 95% lower bound -2.2%).
- Rule 4 (NOT met): harm against today's number at 60.
- Rule 5 (NOT met): harm at the live line of 80. Share stood down changes by -2.45 points.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) at 60 | 62 | 50 | YES |
| missed chances (stood down, clear) at 60 | -50 | -66 | no |
| sunrise at 60 | -5 | -15 | no |
| sunset at 60 | 17 | 5 | YES |
| wrong calls at 80 | 40 | 9 | YES |
| wasted trips (let through, blocked) at 80 | 78 | 57 | YES |
| missed chances (stood down, clear) at 80 | -38 | -52 | no |

### A fixed 02:50 look (same tables and lines)

Days 44, airports 55, units 4756, blocked units 2595.

#### Blend (on the 2 km scale) (no verdict)

- Rule 1 (met): 1238 wrong calls against 1441 for today's number at 60 (14.1% fewer, needs 10.0%; 95% lower bound 8.7%).
- Rule 2 (met): against today's number at its own line, 1444 (14.3% fewer; lower bound 9.0%).
- Rule 3 (met): against the cheap fix, 1453 (14.8% fewer; lower bound 9.1%).
- Rule 4 (met): harm against today's number at 60.
- Rule 5 (met): harm at the live line of 80. Share stood down changes by -3.70 points.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) at 60 | -61 | -212 | no |
| missed chances (stood down, clear) at 60 | -142 | -294 | no |
| sunrise at 60 | -82 | -125 | no |
| sunset at 60 | -121 | -182 | no |
| wrong calls at 80 | -106 | -282 | no |
| wasted trips (let through, blocked) at 80 | 35 | -216 | no |
| missed chances (stood down, clear) at 80 | -141 | -282 | no |

#### Cheap fix (10 km on the 2 km scale) (no verdict)

- Rule 1 (NOT met): 1453 wrong calls against 1441 for today's number at 60 (-0.8% fewer, needs 10.0%; 95% lower bound -2.2%).
- Rule 4 (NOT met): harm against today's number at 60.
- Rule 5 (NOT met): harm at the live line of 80. Share stood down changes by -2.44 points.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) at 60 | 62 | 50 | YES |
| missed chances (stood down, clear) at 60 | -50 | -66 | no |
| sunrise at 60 | -5 | -15 | no |
| sunset at 60 | 17 | 5 | YES |
| wrong calls at 80 | 40 | 9 | YES |
| wasted trips (let through, blocked) at 80 | 78 | 57 | YES |
| missed chances (stood down, clear) at 80 | -38 | -52 | no |

## Three days ahead (T+3): shown only

- Dropped units: 4840 units; 0 dropped for a missing model (glob 0, icon 0, arpege 0, ecmwf 0); 84 for no usable report; 4756 scored, 0 of them without the 2 km model (left out of the promise's next-day column only).

### The rules

Days 44, airports 55, units 4756, blocked units 2595.

#### Blend (on the 2 km scale) (no verdict)

- Rule 1 (met): 1418 wrong calls against 1770 for today's number at 60 (19.9% fewer, needs 10.0%; 95% lower bound 14.3%).
- Rule 2 (met): against today's number at its own line, 1772 (20.0% fewer; lower bound 14.3%).
- Rule 3 (met): against the cheap fix, 1770 (19.9% fewer; lower bound 14.3%).
- Rule 4 (met): harm against today's number at 60.
- Rule 5 (met): harm at the live line of 80. Share stood down changes by -2.40 points.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) at 60 | -206 | -366 | no |
| missed chances (stood down, clear) at 60 | -146 | -235 | no |
| sunrise at 60 | -213 | -270 | no |
| sunset at 60 | -139 | -212 | no |
| wrong calls at 80 | -252 | -393 | no |
| wasted trips (let through, blocked) at 80 | -69 | -279 | no |
| missed chances (stood down, clear) at 80 | -183 | -285 | no |

#### Cheap fix (10 km on the 2 km scale) (no verdict)

- Rule 1 (NOT met): 1770 wrong calls against 1770 for today's number at 60 (0.0% fewer, needs 10.0%; 95% lower bound 0.0%).
- Rule 4 (met): harm against today's number at 60.
- Rule 5 (NOT met): harm at the live line of 80. Share stood down changes by -2.35 points.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) at 60 | 0 | 0 | no |
| missed chances (stood down, clear) at 60 | 0 | 0 | no |
| sunrise at 60 | 0 | 0 | no |
| sunset at 60 | 0 | 0 | no |
| wrong calls at 80 | 20 | -2 | no |
| wasted trips (let through, blocked) at 80 | 66 | 47 | YES |
| missed chances (stood down, clear) at 80 | -46 | -59 | no |

### Does a promise hold?

| Number | Called open | Truly open | With the 2 km model next day | Still open on it | Average error |
|---|---|---|---|---|---|
| today's number (10 km) | 2445 | 58.0% | 2445 | 59.3% | 39.0 |
| cheap fix (10 km on the 2 km scale) | 2445 | 58.0% | 2445 | 59.3% | 39.5 |
| blend (on the 2 km scale) | 2385 | 65.6% | 2385 | 67.3% | 34.2 |

### Each model alone, as it is

| Model | Wrong at 60 | Own line (tuning) | Wrong at it | Average error |
|---|---|---|---|---|
| glob | 37.2% | 49 | 37.3% | 39.0 |
| icon | 30.3% | 60 | 30.3% | 37.9 |
| arpege | 36.2% | 28 | 33.7% | 36.7 |
| ecmwf | 32.9% | 47 | 32.7% | 35.3 |

### By region

| Group | Units | Blocked | Today wrong | Cheap wrong | Blend wrong |
|---|---|---|---|---|---|
| scotland_ni | 1031 | 46.2% | 36.1% | 36.1% | 24.5% |
| north | 1227 | 55.3% | 38.5% | 38.5% | 31.2% |
| south_west | 478 | 65.5% | 37.2% | 37.2% | 35.4% |
| south_east | 2020 | 55.8% | 37.0% | 37.0% | 30.3% |

### By event

| Group | Units | Blocked | Today wrong | Cheap wrong | Blend wrong |
|---|---|---|---|---|---|
| sunrise | 2380 | 54.1% | 36.6% | 36.6% | 27.6% |
| sunset | 2376 | 55.1% | 37.8% | 37.8% | 32.0% |

### Without fog

Days 44, airports 55, units 4744, blocked units 2568.

#### Blend (on the 2 km scale) (no verdict)

- Rule 1 (met): 1416 wrong calls against 1757 for today's number at 60 (19.4% fewer, needs 10.0%; 95% lower bound 13.7%).
- Rule 2 (met): against today's number at its own line, 1754 (19.3% fewer; lower bound 13.4%).
- Rule 3 (met): against the cheap fix, 1757 (19.4% fewer; lower bound 13.7%).
- Rule 4 (met): harm against today's number at 60.
- Rule 5 (met): harm at the live line of 80. Share stood down changes by -2.47 points.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) at 60 | -199 | -360 | no |
| missed chances (stood down, clear) at 60 | -142 | -230 | no |
| sunrise at 60 | -203 | -263 | no |
| sunset at 60 | -138 | -210 | no |
| wrong calls at 80 | -251 | -388 | no |
| wasted trips (let through, blocked) at 80 | -67 | -275 | no |
| missed chances (stood down, clear) at 80 | -184 | -289 | no |

#### Cheap fix (10 km on the 2 km scale) (no verdict)

- Rule 1 (NOT met): 1757 wrong calls against 1757 for today's number at 60 (0.0% fewer, needs 10.0%; 95% lower bound 0.0%).
- Rule 4 (met): harm against today's number at 60.
- Rule 5 (NOT met): harm at the live line of 80. Share stood down changes by -2.36 points.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) at 60 | 0 | 0 | no |
| missed chances (stood down, clear) at 60 | 0 | 0 | no |
| sunrise at 60 | 0 | 0 | no |
| sunset at 60 | 0 | 0 | no |
| wrong calls at 80 | 20 | -2 | no |
| wasted trips (let through, blocked) at 80 | 66 | 47 | YES |
| missed chances (stood down, clear) at 80 | -46 | -59 | no |

### A fixed 02:50 look (same tables and lines)

Days 44, airports 55, units 4756, blocked units 2595.

#### Blend (on the 2 km scale) (no verdict)

- Rule 1 (met): 1423 wrong calls against 1770 for today's number at 60 (19.6% fewer, needs 10.0%; 95% lower bound 13.8%).
- Rule 2 (met): against today's number at its own line, 1772 (19.7% fewer; lower bound 13.8%).
- Rule 3 (met): against the cheap fix, 1770 (19.6% fewer; lower bound 13.8%).
- Rule 4 (met): harm against today's number at 60.
- Rule 5 (met): harm at the live line of 80. Share stood down changes by -2.14 points.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) at 60 | -207 | -369 | no |
| missed chances (stood down, clear) at 60 | -140 | -230 | no |
| sunrise at 60 | -211 | -270 | no |
| sunset at 60 | -136 | -208 | no |
| wrong calls at 80 | -248 | -389 | no |
| wasted trips (let through, blocked) at 80 | -73 | -281 | no |
| missed chances (stood down, clear) at 80 | -175 | -271 | no |

#### Cheap fix (10 km on the 2 km scale) (no verdict)

- Rule 1 (NOT met): 1770 wrong calls against 1770 for today's number at 60 (0.0% fewer, needs 10.0%; 95% lower bound 0.0%).
- Rule 4 (met): harm against today's number at 60.
- Rule 5 (NOT met): harm at the live line of 80. Share stood down changes by -2.35 points.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) at 60 | 0 | 0 | no |
| missed chances (stood down, clear) at 60 | 0 | 0 | no |
| sunrise at 60 | 0 | 0 | no |
| sunset at 60 | 0 | 0 | no |
| wrong calls at 80 | 20 | -2 | no |
| wasted trips (let through, blocked) at 80 | 66 | 47 | YES |
| missed chances (stood down, clear) at 80 | -46 | -59 | no |

## Run start times used (viewpoint rows)

- lead 1 0250 arpege: sunrise 12Z, 2 days before: 55; sunrise 18Z, 2 days before: 4565; sunset 12Z, 2 days before: 55; sunset 18Z, 2 days before: 4565
- lead 1 0250 ecmwf: sunrise 18Z, 2 days before: 4620; sunset 18Z, 2 days before: 4620
- lead 1 0250 glob: sunrise 18Z, 2 days before: 4620; sunset 18Z, 2 days before: 4620
- lead 1 0250 icon: sunrise 18Z, 2 days before: 4510; sunset 18Z, 2 days before: 4510
- lead 1 0250 ukmo: sunrise 18Z, 2 days before: 55; sunrise 21Z, 2 days before: 4565; sunset 18Z, 2 days before: 55; sunset 21Z, 2 days before: 4565
- lead 1 main arpege: sunrise 00Z, 1 days before: 550; sunrise 12Z, 2 days before: 55; sunrise 18Z, 2 days before: 4015; sunset 00Z, 1 days before: 550; sunset 12Z, 2 days before: 55; sunset 18Z, 2 days before: 4015
- lead 1 main ecmwf: sunrise 18Z, 2 days before: 4620; sunset 18Z, 2 days before: 4620
- lead 1 main glob: sunrise 12Z, 2 days before: 110; sunrise 18Z, 2 days before: 4510; sunset 12Z, 2 days before: 110; sunset 18Z, 2 days before: 4510
- lead 1 main icon: sunrise 00Z, 1 days before: 660; sunrise 18Z, 2 days before: 3850; sunset 00Z, 1 days before: 660; sunset 18Z, 2 days before: 3850
- lead 1 main ukmo: sunrise 18Z, 2 days before: 55; sunrise 21Z, 2 days before: 4565; sunset 18Z, 2 days before: 55; sunset 21Z, 2 days before: 4565
- lead 1 same glob: sunrise 12Z, 2 days before: 110; sunrise 18Z, 2 days before: 4510; sunset 12Z, 2 days before: 110; sunset 18Z, 2 days before: 4510
- lead 1 same ukmo: sunrise 12Z, 2 days before: 110; sunrise 18Z, 2 days before: 4510; sunset 12Z, 2 days before: 110; sunset 18Z, 2 days before: 4510
- lead 2 0250 arpege: sunrise 12Z, 3 days before: 55; sunrise 18Z, 3 days before: 4565; sunset 12Z, 3 days before: 55; sunset 18Z, 3 days before: 4565
- lead 2 0250 ecmwf: sunrise 18Z, 3 days before: 4620; sunset 18Z, 3 days before: 4620
- lead 2 0250 glob: sunrise 00Z, 3 days before: 55; sunrise 12Z, 3 days before: 4565; sunset 00Z, 3 days before: 55; sunset 12Z, 3 days before: 4565
- lead 2 0250 icon: sunrise 18Z, 3 days before: 4455; sunset 18Z, 3 days before: 4455
- lead 2 main arpege: sunrise 00Z, 2 days before: 495; sunrise 12Z, 3 days before: 55; sunrise 18Z, 3 days before: 4070; sunset 00Z, 2 days before: 495; sunset 12Z, 3 days before: 55; sunset 18Z, 3 days before: 4070
- lead 2 main ecmwf: sunrise 18Z, 3 days before: 4620; sunset 18Z, 3 days before: 4620
- lead 2 main glob: sunrise 00Z, 3 days before: 55; sunrise 12Z, 3 days before: 4565; sunset 00Z, 3 days before: 55; sunset 12Z, 3 days before: 4565
- lead 2 main icon: sunrise 00Z, 2 days before: 660; sunrise 18Z, 3 days before: 3795; sunset 00Z, 2 days before: 660; sunset 18Z, 3 days before: 3795
- lead 3 0250 arpege: sunrise 12Z, 4 days before: 55; sunrise 18Z, 4 days before: 4565; sunset 12Z, 4 days before: 55; sunset 18Z, 4 days before: 4565
- lead 3 0250 ecmwf: sunrise 18Z, 4 days before: 4620; sunset 18Z, 4 days before: 4620
- lead 3 0250 glob: sunrise 00Z, 4 days before: 55; sunrise 12Z, 4 days before: 4565; sunset 00Z, 4 days before: 55; sunset 12Z, 4 days before: 4565
- lead 3 0250 icon: sunrise 18Z, 4 days before: 4400; sunset 18Z, 4 days before: 4400
- lead 3 main arpege: sunrise 00Z, 3 days before: 440; sunrise 12Z, 4 days before: 55; sunrise 18Z, 4 days before: 4125; sunset 00Z, 3 days before: 440; sunset 12Z, 4 days before: 55; sunset 18Z, 4 days before: 4125
- lead 3 main ecmwf: sunrise 18Z, 4 days before: 4620; sunset 18Z, 4 days before: 4620
- lead 3 main glob: sunrise 00Z, 4 days before: 55; sunrise 12Z, 4 days before: 4565; sunset 00Z, 4 days before: 55; sunset 12Z, 4 days before: 4565
- lead 3 main icon: sunrise 00Z, 3 days before: 660; sunrise 18Z, 4 days before: 3740; sunset 00Z, 3 days before: 660; sunset 18Z, 4 days before: 3740

## Inputs

- forecasts.csv.gz: sha256 d63e93498a3a477eaf2e4001baabff034730684aa811a9808a06bd9f8325a454
- observations.csv.gz: sha256 3507af32a276ba6befbe04180f221b5a174710de3cb3c41648b48491a0c3c5c0
- runs.csv.gz: sha256 2fe724b313b73f1f60d22161d933f03ac25650c00030f5c07b6af19317030847
- stations.csv: sha256 e6e9aab2ee4f4dd230923051fe849dd154e5aaf52ba0b1090d4549f171905469
- viewpoints.csv.gz: sha256 2333788efa5edf92ba60ceee9f7fa92b8476f735c318569a625d199255ef8e5c
