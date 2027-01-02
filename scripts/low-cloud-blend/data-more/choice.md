# More models in the low-cloud blend: the choice

**Chosen: E.**

Days 43, airports 55, units 11623, blocked units 6375.

| Set | Wrong calls | Fewer than Now | Wrong, rescue form | Fewer than Now | Dropped because |
|---|---|---|---|---|---|
| Now | 2445 |  | 2647 |  |  |
| A | 2452 | -0.3% | 2648 | -0.0% | fewer than 3% fewer wrong calls, no fewer in rescue form |
| B | 2413 | 1.3% | 2624 | 0.9% | fewer than 3% fewer wrong calls |
| C | 2384 | 2.5% | 2620 | 1.0% | fewer than 3% fewer wrong calls |
| D | 2412 | 1.3% | 2610 | 1.4% | fewer than 3% fewer wrong calls |
| E | 2347 | 4.0% | 2578 | 2.6% |  |

- E is the best of the smallest size left (6 models)

## Shown, but deciding nothing

### Each model alone, and Now with AIGFS

| Set | Units | Wrong | Now's wrong, same units | Wrong, rescue form | Now's, rescue form |
|---|---|---|---|---|---|
| ukmo alone | 11623 | 2952 | 2445 | 2952 | 2647 |
| icon alone | 11623 | 2751 | 2445 | 2773 | 2647 |
| arpege alone | 11623 | 2889 | 2445 | 2831 | 2647 |
| ecmwf alone | 11623 | 2669 | 2445 | 2727 | 2647 |
| dmi alone | 11623 | 2742 | 2445 | 2821 | 2647 |
| aifs alone | 11623 | 2679 | 2445 | 2752 | 2647 |
| ecmwf9 alone | 11623 | 2691 | 2445 | 2742 | 2647 |
| aigfs alone | 11623 | 3445 | 2445 | 3156 | 2647 |
| Now + AIGFS | 11623 | 2473 | 2445 | 2665 | 2647 |

### By look, event and region (wrong calls / wrong calls in rescue form)

| Group | Units | Now | A | B | C | D | E |
|---|---|---|---|---|---|---|---|
| afternoon | 2323 | 457 / 501 | 462 / 507 | 438 / 487 | 452 / 499 | 438 / 486 | 437 / 489 |
| overnight | 4650 | 950 / 1038 | 960 / 1040 | 959 / 1042 | 947 / 1033 | 955 / 1035 | 925 / 1013 |
| evening | 4650 | 1038 / 1108 | 1030 / 1101 | 1016 / 1095 | 985 / 1088 | 1019 / 1089 | 985 / 1076 |
| sunrise | 4654 | 1022 / 1072 | 1014 / 1062 | 1018 / 1067 | 1000 / 1059 | 1021 / 1059 | 988 / 1034 |
| sunset | 6969 | 1423 / 1575 | 1438 / 1586 | 1395 / 1557 | 1384 / 1561 | 1391 / 1551 | 1359 / 1544 |
| scotland_ni | 2525 | 523 / 542 | 527 / 547 | 510 / 538 | 505 / 530 | 508 / 533 | 501 / 526 |
| north | 2997 | 672 / 734 | 674 / 733 | 650 / 723 | 658 / 725 | 659 / 720 | 646 / 717 |
| south_west | 1167 | 257 / 292 | 257 / 290 | 261 / 286 | 255 / 290 | 260 / 288 | 252 / 280 |
| south_east | 4934 | 993 / 1079 | 994 / 1078 | 992 / 1077 | 966 / 1075 | 985 / 1069 | 948 / 1055 |

### Without fog

| Set | Wrong calls | Fewer than Now | Wrong, rescue form | Fewer than Now |
|---|---|---|---|---|
| Now | 2425 |  | 2622 |  |
| A | 2430 | -0.2% | 2623 | -0.0% |
| B | 2391 | 1.4% | 2599 | 0.9% |
| C | 2364 | 2.5% | 2595 | 1.0% |
| D | 2390 | 1.4% | 2585 | 1.4% |
| E | 2325 | 4.1% | 2553 | 2.6% |

### With the thin-strip exemption on both sides

| Set | Wrong calls | Fewer than Now | Wrong, rescue form | Fewer than Now |
|---|---|---|---|---|
| Now | 2487 |  | 2735 |  |
| A | 2483 | 0.2% | 2745 | -0.4% |
| B | 2464 | 0.9% | 2736 | -0.0% |
| C | 2422 | 2.6% | 2729 | 0.2% |
| D | 2455 | 1.3% | 2723 | 0.4% |
| E | 2387 | 4.0% | 2695 | 1.5% |

### Disagreement

| Spread between Now's four cones | Units | Now wrong | E wrong |
|---|---|---|---|
| under 20 points | 3111 | 8.0% | 7.9% |
| 20 to 49 | 4915 | 22.3% | 21.7% |
| 50 and over | 3597 | 30.5% | 28.7% |

## Irish airports, scored apart (decide nothing)

Units 430, blocked 248.

| Set | Wrong calls | Fewer than Now | Wrong, rescue form | Fewer than Now |
|---|---|---|---|---|
| Now | 85 |  | 96 |  |
| A | 84 | 1.2% | 95 | 1.0% |
| B | 87 | -2.4% | 97 | -1.0% |
| C | 89 | -4.7% | 98 | -2.1% |
| D | 86 | -1.2% | 96 | 0.0% |
| E | 86 | -1.2% | 96 | 0.0% |

## Inputs

- blend_score.py: sha256 dc1620e1307c573865222ab9b9aea74d4d01c67b646d2da00758bd587d21c481
- cone_common.py: sha256 ab83e2ef1e4a4d86bc244c1a900f3d6ec74ba7224c9ee871c946ee0488b675f9
- cone_score.py: sha256 10ca8af4b15212508480349d0671e2d7b85c3158110a362a946a2ba7935a1a20
- data-cone/choice.json: sha256 e4be93a9b20f828c273b6514a8d94b89ea397acfd4a2078aa42783c4ab8d8ba2
- data-cone/forecasts.csv.gz: sha256 aab88f08f453f01a3b3e92e4389f7d85c51e001f287f3309ad535a3e2f3071a2
- data-cone/observations.csv.gz: sha256 76a8f26e8337480f8ca068c0bf025a2a6a2ae8e4d3ef1e6acb7e03f2493a1e90
- data-more/forecasts_uk.csv.gz: sha256 f75a4ab9606ce416bc5f7acba29978105ebb92f57803cd47157beeeb34d8be44
- data-more/tables.json: sha256 3e6e72136361903ebfe24c826dac3bca14e23eb8b5be7d62aa07a6a0f9705b2f
- data/stations.csv: sha256 e6e9aab2ee4f4dd230923051fe849dd154e5aaf52ba0b1090d4549f171905469
- more_score.py: sha256 802206054957a728cac52e19fa01ddc5f2ad88e6f58509a824f23f75535e2137
