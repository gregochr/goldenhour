# Should lying snow move a star? The forecast check

**Status: measured 2026-12-27. The owner agreed: snow moves no star, and the badge will say which kind of snow it is.**

The question: when the app says snow will be lying some mornings ahead, how often is it still there on the day?

## Method

`PointSnowpack`'s rules, re-implemented in a throwaway script, for 08:00 UTC at 12 places (approximate coordinates), "lying" being 3 mm of
snow water or more, as the "Fresh snow" badge uses. Past forecasts came from Open-Meteo's previous-runs archive: January to March 2024, the winters
of 2024-25 and 2025-26, and 25 October to 26 December 2026. Each forecast was rebuilt as it stood 1 to 4 days ahead and compared with the same
sums on the day's own weather. Eight of 48 place-winters could not be fetched, mostly Buttermere and Sutton Bank.

## Results

| Days ahead | Higher places: still there | Snow it caught | Low places: still there | Snow it caught |
|---|---|---|---|---|
| 1 | 161 of 186 (87%) | 83% | 19 of 27 (70%) | 63% |
| 2 | 150 of 183 (82%) | 78% | 9 of 17 (53%) | 30% |
| 3 | 146 of 200 (73%) | 76% | 7 of 16 (44%) | 23% |
| 4 | 136 of 213 (64%) | 70% | 4 of 12 (33%) | 13% |

Higher: Windy Gyle, High Force, Malham Tarn, Harbottle Hills, Steel Rigg, Sutton Bank. Low: St Mary's, Bamburgh, Whitby, Durham, Rydal Water,
Buttermere.

**What matters is whether the snow has already fallen when the forecast is made.**

| Days ahead | Higher, already lying | Higher, still to fall | Low, already lying | Low, still to fall |
|---|---|---|---|---|
| 1 | 98% | 58% | 15 of 16 | 4 of 11 |
| 2 | 96% | 62% | 7 of 8 | 2 of 9 |
| 3 | 92% | 58% | 6 of 7 | 1 of 9 |
| 4 | 93% | 49% | 3 of 3 | 1 of 9 |

**Limits.** "Still there" is the weather model's word, not an observation. Mornings come in runs: there were about 75 separate spells, 11 of
them at low places. The low-place figures are small counts.

## Recommendation

- **No star for snow.** A star would mostly be moved by snow still to fall, which is about even odds on the hills and worse on low ground.
- **Consider saying which kind it is.** Snow already lying is dependable; snow still to fall is not. The badge treats both alike.
- **Next evidence:** an optional "Was there snow on the ground?" in "How was it?", since nothing here has been checked against the ground.
