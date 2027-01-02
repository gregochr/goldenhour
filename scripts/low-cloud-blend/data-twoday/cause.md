# Why low cloud jumps the next day: question 1

Jump = U1 - G2 = freshness (G1 - G2) + model (U1 - G1). All days pooled; 95% intervals from 2000 draws of 5-day blocks, seed 20261231.

## Mean low cloud, points

**Reading: no average jump.**

| Split | Units | Days | Jump | Freshness | Model | Model minus freshness | Reading |
|---|---|---|---|---|---|---|---|
| main | 8910 | 81 | +0.67 (-3.89 to +5.07) | -0.88 (-3.23 to +1.73) | +1.55 (-3.64 to +5.80) | +2.43 (-4.23 to +7.98) | no average jump |
| G1 and U1 from the same start time | 8910 | 81 | +0.05 (-4.79 to +4.59) | -0.88 (-3.23 to +1.73) | +0.93 (-4.36 to +5.36) | +1.81 (-4.86 to +7.40) | no average jump |
| G1 thinned to three-hourly steps | 8910 | 81 | +0.67 (-3.89 to +5.07) | -0.98 (-3.31 to +1.59) | +1.65 (-3.42 to +5.85) | +2.63 (-3.76 to +7.96) | no average jump |
| event hours on a three-hourly step only | 3747 | 53 | +2.70 (-4.77 to +8.46) | -0.12 (-4.05 to +4.48) | +2.83 (-5.07 to +7.75) | +2.95 (-7.40 to +10.23) | no average jump |
| a fixed 02:50 look | 8910 | 81 | +0.67 (-3.89 to +5.07) | -0.85 (-3.21 to +1.75) | +1.53 (-3.66 to +5.79) | +2.38 (-4.27 to +7.90) | no average jump |

## Share over 60, percentage points

**Reading: no average jump.**

| Split | Units | Days | Jump | Freshness | Model | Model minus freshness | Reading |
|---|---|---|---|---|---|---|---|
| main | 8910 | 81 | +0.02 (-5.57 to +5.33) | -0.30 (-3.05 to +2.57) | +0.33 (-6.35 to +6.05) | +0.63 (-8.01 to +7.64) | no average jump |
| G1 and U1 from the same start time | 8910 | 81 | -0.58 (-6.45 to +5.04) | -0.30 (-3.05 to +2.57) | -0.28 (-7.03 to +5.43) | +0.02 (-8.44 to +7.27) | no average jump |
| G1 thinned to three-hourly steps | 8910 | 81 | +0.02 (-5.57 to +5.33) | -0.46 (-3.23 to +2.45) | +0.48 (-5.98 to +5.90) | +0.94 (-7.37 to +7.64) | no average jump |
| event hours on a three-hourly step only | 3747 | 53 | +2.99 (-6.42 to +10.35) | -0.21 (-4.48 to +4.75) | +3.20 (-7.42 to +10.11) | +3.42 (-10.64 to +12.72) | no average jump |
| a fixed 02:50 look | 8910 | 81 | +0.02 (-5.57 to +5.33) | -0.31 (-3.05 to +2.57) | +0.34 (-6.35 to +6.07) | +0.65 (-8.05 to +7.64) | no average jump |

## Dropped units

8910 units from 2026-10-09 to 2026-12-28.

- main: 0 dropped, 8910 kept
- G1 and U1 from the same start time: 0 dropped, 8910 kept
- G1 thinned to three-hourly steps: 0 dropped, 8910 kept
- event hours on a three-hourly step only: 5163 dropped, 3747 kept
- a fixed 02:50 look: 0 dropped, 8910 kept

In the main split, missing: G2 0, G1 0, U1 0.

## Shown, unable to change either reading

Share over 80, percent: G2 31.98, G1 33.54, U1 31.41.

### Beside the airport reports (8388 units with a usable report)

Observed low cloud: 50.9%.

| | Mean | Share over 60 | Wrong calls at 60 |
|---|---|---|---|
| G2 | 52.60 | 47.2% | 2596 |
| G1 | 51.84 | 47.0% | 2433 |
| U1 | 53.82 | 47.8% | 2397 |

60 or less on G2 and over 60 on U1: 1431 units (16.1%). Of the 1350 with a report, U1 was right (low cloud) in 767 and G2 was right (clear) in 583.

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
