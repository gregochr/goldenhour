# The blend at our own places: Part A result

Met Office cone's own line (tuning days): 62. Bootstrap 2000 draws of 5-day blocks, seed 20261230.

**Verdict: PASS**

Days 43, stations 55, units 11623, blocked units 6375.

- Rule 1 (met): blend 2445 wrong calls, Met Office cone at 60 2952 (17.2% fewer, needs 10.0%; 95% lower bound 13.1%).
- Rule 2 (met): against the Met Office cone at its own line 2940 (16.8% fewer; lower bound 12.6%).
- Rule 3 (met): harm against the Met Office cone at 60.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) | -217 | -364 | no |
| missed chances (stood down, clear) | -290 | -483 | no |
| sunrise | -176 | -232 | no |
| sunset | -331 | -444 | no |
| afternoon | -107 | -150 | no |
| overnight | -240 | -297 | no |
| evening | -160 | -222 | no |

## Shown, but not deciding

### Without fog

**Verdict: PASS**

Days 43, stations 55, units 11593, blocked units 6315.

- Rule 1 (met): blend 2425 wrong calls, Met Office cone at 60 2929 (17.2% fewer, needs 10.0%; 95% lower bound 13.1%).
- Rule 2 (met): against the Met Office cone at its own line 2901 (16.4% fewer; lower bound 12.1%).
- Rule 3 (met): harm against the Met Office cone at 60.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) | -214 | -359 | no |
| missed chances (stood down, clear) | -290 | -483 | no |
| sunrise | -175 | -231 | no |
| sunset | -329 | -441 | no |
| afternoon | -106 | -148 | no |
| overnight | -239 | -297 | no |
| evening | -159 | -221 | no |

### By region

| Group | Units | Blocked | Met Office wrong | Blend wrong |
|---|---|---|---|---|
| scotland_ni | 2525 | 46.5% | 25.1% | 20.7% |
| north | 2997 | 55.2% | 26.7% | 22.4% |
| south_west | 1167 | 65.0% | 27.3% | 22.0% |
| south_east | 4934 | 56.5% | 24.3% | 20.1% |

### By look and event

| Group | Units | Blocked | Met Office wrong | Blend wrong |
|---|---|---|---|---|
| afternoon sunset | 2323 | 55.2% | 24.3% | 19.7% |
| overnight sunrise | 2327 | 54.3% | 26.5% | 21.1% |
| overnight sunset | 2323 | 55.2% | 24.7% | 19.7% |
| evening sunrise | 2327 | 54.3% | 25.0% | 22.8% |
| evening sunset | 2323 | 55.2% | 26.5% | 21.9% |

### With the thin-strip exemption on both sides

**Verdict: PASS**

Days 43, stations 55, units 11623, blocked units 6375.

- Rule 1 (met): blend 2487 wrong calls, Met Office cone at 60 2926 (15.0% fewer, needs 10.0%; 95% lower bound 10.4%).
- Rule 2 (met): against the Met Office cone at its own line 2940 (15.4% fewer; lower bound 11.1%).
- Rule 3 (met): harm against the Met Office cone at 60.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) | -233 | -415 | no |
| missed chances (stood down, clear) | -206 | -383 | no |
| sunrise | -152 | -218 | no |
| sunset | -287 | -423 | no |
| afternoon | -95 | -152 | no |
| overnight | -177 | -226 | no |
| evening | -167 | -225 | no |

### Flips

| Flip | Count | Blend right | Met Office right |
|---|---|---|---|
| newly stood down | 786 | 494 | 292 |
| newly let through | 859 | 582 | 277 |

### Without the 0 units with a cone point east of 1.8E or south of 49.9N

**Verdict: PASS**

Days 43, stations 55, units 11623, blocked units 6375.

- Rule 1 (met): blend 2445 wrong calls, Met Office cone at 60 2952 (17.2% fewer, needs 10.0%; 95% lower bound 13.1%).
- Rule 2 (met): against the Met Office cone at its own line 2940 (16.8% fewer; lower bound 12.6%).
- Rule 3 (met): harm against the Met Office cone at 60.

| Check | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| wasted trips (let through, blocked) | -217 | -364 | no |
| missed chances (stood down, clear) | -290 | -483 | no |
| sunrise | -176 | -232 | no |
| sunset | -331 | -444 | no |
| afternoon | -107 | -150 | no |
| overnight | -240 | -297 | no |
| evening | -160 | -222 | no |

## Inputs

- forecasts.csv.gz: sha256 aab88f08f453f01a3b3e92e4389f7d85c51e001f287f3309ad535a3e2f3071a2
- observations.csv.gz: sha256 76a8f26e8337480f8ca068c0bf025a2a6a2ae8e4d3ef1e6acb7e03f2493a1e90
- stations.csv: sha256 e6e9aab2ee4f4dd230923051fe849dd154e5aaf52ba0b1090d4549f171905469
- viewpoints.csv.gz: sha256 d2f64b5f03f6c895250ed87718cdee46d355b2913703ffc4b4f0632e12e6345d
