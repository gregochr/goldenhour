# Claude Design brief: why the forecast stops at three days

Draw one graph for PhotoCast's public website, on the page "Behind the forecast". PhotoCast rates sunrises and sunsets for
landscape photographers. Attached: `sketches.png`, three rough ideas. **A, the path, is the favourite.** Improve it, and
offer one different idea of your own if you have a better one.

## What it must say, at a glance
Up to three days ahead, the forecast is about as close as it is on the day. At four days ahead the gap is wider, and it is wider still at six. PhotoCast rates up to three days ahead.

## The data (exact; do not change, smooth away or exaggerate)
Average gap in low cloud between the forecast and a reconstruction of the weather, in percentage points:

| Today | Tomorrow | 2 days | 3 days | 4 days | 5 days | 6 days |
|---|---|---|---|---|---|---|
| 25.5 | 25.7 | 24.4 | 24.9 | 29.3 | 30.8 | 33.6 |

Using the forecast for a different day in the same month: 42.0. Label it "A different day's forecast", not "guessing".

- Print the numbers rounded: 26, 26, 24, 25, 29, 31, 34 and 42.
- The scale starts at zero, and all eight values sit at their true height on it. A curve must pass through each value.
- Days 4 to 6 are still better than a different day's forecast. Don't draw them as hopeless.
- Anything that isn't data (a figure, a tripod, hills behind) must not look like a measurement.

## Idea A
A path across a landscape, its height the gap. It runs level for today to day three, then climbs towards a cloud base at 42.
A photographer with a tripod stands where the ratings stop. Solid ground up to there; beyond, a fainter, dotted path.
Label the two parts "What PhotoCast rates" and "Not rated".

## Look
- Calm and flat, Figtree only, sentence case, British English. No gradients, glow or cartoon style.
- Dark is the default, and a light version is needed too.
  Dark: background #0E141B, panel #121A22, surface #172029, text #EDF2F7, #A9B6C5 and #93A1B2, lines #26323F, #33414F and #64768B.
  Light: background #F2F5F8, panel #E9EEF3, surface #FFFFFF, text #132030, #445366 and #5A697B, lines #D6DDE6, #C3CCD6 and #6F8095.
- **No orange, amber, yellow or red.** On this site warm colour means "worth going" and nothing else.
- Text contrast at least 4.5:1. Don't rely on colour alone to separate rated from not rated.

## Deliver
- Inline SVG, no script, no raster images: a wide version (about 660px) and a phone version (about 335px, text no smaller than 11px).
- Both in dark and light, plus a PNG of each.
