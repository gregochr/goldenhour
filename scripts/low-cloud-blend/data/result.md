# Low-cloud blend: test-day result

Candidate chosen on tuning days: `mean_no_gfs` (best single other model: `icon`). Observed low cloud on test days 55.0%, tuning 44.4%. Bootstrap: 2000 draws of 5-day circular blocks, seed 20261230.

**Outcome: PASS**

Test days 43, stations 55, units 11590, observed low-cloud units 6373.

- Rule 1 (met): 2497 wrong calls against 3088 for the Met Office point at its own line (19.1% fewer; needs 15.0%), and 3107 for ours at 60%.
- Rule 2 (met): 95% lower bound 15.9%.
- Rule 3 (met): 2497 against 2973 for the 10 km Met Office mean (16.0% fewer, lower bound 12.1%).
- Rule 4 (met): harm against the Met Office point.

| Slice | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| missed low cloud | -366 | -540 | no |
| low cloud that never came | -225 | -400 | no |
| event sunrise | -232 | -291 | no |
| event sunset | -359 | -447 | no |
| look afternoon | -100 | -137 | no |
| look overnight | -253 | -316 | no |
| look evening | -238 | -293 | no |

## Shown, but unable to change the verdict

### Each forecast at its own line

| Forecast | Line | Wrong calls | Average error, points |
|---|---|---|---|
| ukmo | 66.41 | 26.6% | 29.9 |
| ukmo10 | 62.37 | 25.7% | 29.9 |
| icon | 61.00 | 24.7% | 32.8 |
| arpege | 23.00 | 24.7% | 27.2 |
| gfs | 30.00 | 29.7% | 30.5 |
| ecmwf | 37.67 | 23.6% | 28.0 |
| mean_all | 47.73 | 22.4% | 29.7 |
| mean_no_gfs | 47.43 | 21.5% | 29.5 |
| ukmo_half | 54.25 | 23.6% | 29.7 |
| ukmo at 60% (ours) | >60 | 26.8% | |

The 10 km Met Office mean alone against the point: 3.7% fewer wrong calls (95% lower bound 2.6%).

### Regions (lat/lon boxes, see blend_score.region)

| Group | Units | Observed low | Candidate wrong | Met Office point wrong |
|---|---|---|---|---|
| scotland_ni | 2519 | 48.0% | 21.4% | 27.3% |
| north | 2997 | 53.7% | 23.4% | 27.0% |
| south_west | 1148 | 62.9% | 22.6% | 28.2% |
| south_east | 4926 | 57.5% | 20.3% | 25.7% |

### Looks

| Group | Units | Observed low | Candidate wrong | Met Office point wrong |
|---|---|---|---|---|
| afternoon | 2314 | 53.6% | 21.0% | 25.4% |
| overnight | 4638 | 55.3% | 21.1% | 26.5% |
| evening | 4638 | 55.3% | 22.3% | 27.4% |

### Sunrise and sunset

| Group | Units | Observed low | Candidate wrong | Met Office point wrong |
|---|---|---|---|---|
| sunrise | 4648 | 57.0% | 20.6% | 25.6% |
| sunset | 6942 | 53.6% | 22.2% | 27.3% |

### Met Office lead

| Group | Units | Observed low | Candidate wrong | Met Office point wrong |
|---|---|---|---|---|
| 7-12 h | 4583 | 55.5% | 20.6% | 25.5% |
| 13-18 h | 4589 | 55.2% | 21.7% | 26.6% |
| 19 h and over | 2418 | 53.6% | 23.2% | 29.0% |

### Spread between the five models (max minus min)

| Group | Units | Observed low | Candidate wrong | Met Office point wrong |
|---|---|---|---|---|
| under 20 points | 2520 | 69.2% | 4.6% | 4.6% |
| 20 to 50 | 2989 | 55.9% | 15.6% | 17.7% |
| 50 and over | 6081 | 48.6% | 31.5% | 40.2% |

## The verdict without fog (lines fitted without fog on tuning days)

**Outcome: PASS**

Test days 43, stations 55, units 11558, observed low-cloud units 6307.

- Rule 1 (met): 2484 wrong calls against 3085 for the Met Office point at its own line (19.5% fewer; needs 15.0%), and 3079 for ours at 60%.
- Rule 2 (met): 95% lower bound 15.9%.
- Rule 3 (met): 2484 against 2945 for the 10 km Met Office mean (15.7% fewer, lower bound 11.1%).
- Rule 4 (met): harm against the Met Office point.

| Slice | Extra errors | 95% bound of extra | Harm |
|---|---|---|---|
| missed low cloud | -402 | -593 | no |
| low cloud that never came | -199 | -374 | no |
| event sunrise | -230 | -296 | no |
| event sunset | -371 | -460 | no |
| look afternoon | -109 | -149 | no |
| look overnight | -254 | -314 | no |
| look evening | -238 | -298 | no |

## Omitted descriptive items

- results on days with and without rain (not extracted)
- the Met Office 10 km global model as a sixth member (not extracted)
- mean of three stations along one sun line (not built)
- mid and high cloud (airport reports omit it)

## Inputs

- forecasts.csv.gz: sha256 66db4386fbcf13a97b90f1e340f5734686c4960fd0b82ed9ce1bca1a1545cc41
- observations.csv.gz: sha256 28ad712635bd071506577dc9119c1690b2eb9722076f722bd2dfcae7e8f6de2f
- stations.csv: sha256 e6e9aab2ee4f4dd230923051fe849dd154e5aaf52ba0b1090d4549f171905469
