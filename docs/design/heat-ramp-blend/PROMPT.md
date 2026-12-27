# Heat ramp: keep Fell's cool blues, bring back the old saturated warm end

**Owner decision (2026-12-21):** the heat map's warm end stopped selling a good morning.
- **The light theme looks muddy.** Its 3★ is a tan (`#D2A06A`) and its 5★ a dark rust (`#A33A17`). The light "ink bloom" multiplies more rust over the best spots, so a Worth it morning paints as terracotta (`owner-before-light.png`, circled).
- **The pre-Fell "temperature" ramp sold conditions** with saturated gold → orange → red.
- **But reverting is wrong:**
  - Its 5★ red is *darker* than its 4★ orange in dark.
  - Its 4.3★ and 5★ fall outside the warm hue band, and red means a Met Office warning in the app.
  - Its 3★→4★ colour-blind separation is 9, under the threshold of 10.

**The blend:** keep today's cool stops (1★–2.8★) exactly, and the luminance rules (dark rises to 5★, light's warm stops deepen to 5★). Replace the warm stops (3★ and up) with saturated gold → fire orange, ending in bright gold in dark and vermilion-orange in light. The light bloom takes the new 5★ colour instead of rust.

See `comparison.html` (open it in a browser; screenshot `comparison-1280.png`) and `thumbnails-old-now-blend.png`. Both use the repo's own `heatFieldKernel.paint` at thumbnail settings. Measuring scripts are in `reference/`, for reference only; don't commit them.

Repo state checked: main @ 325bf5e.

---

## 1. Ramp stops (`frontend/src/utils/palette.js`)

`STOPS_DARK` (1, 2.2, 2.8 unchanged):

| score | now | new |
|---|---|---|
| 3 | `#B0743A` | **`#C4883A`** |
| 3.2 | `#BC7B3B` | **`#CF8C36`** |
| 3.9 | `#E8963F` | **`#FF9F40`** |
| 4.3 | `#F3AA58` | **`#FFB650`** |
| 5 | `#FFC98E` | **`#FFD27A`** |

`STOPS_LIGHT` (1, 2.2, 2.8 unchanged):

| score | now | new |
|---|---|---|
| 3 | `#D2A06A` | **`#EDB54E`** |
| 3.2 | `#D3965C` | **`#EFA340`** |
| 3.9 | `#D9772A` | **`#EC7322`** |
| 4.3 | `#BD501B` | **`#DE561A`** |
| 5 | `#A33A17` | **`#C43E10`** |

- **Light bloom** (the `LIGHT` palette's `bloom`): `[163, 58, 23]` becomes **`[196, 62, 16]`**, the new light 5★ (`--color-heat-5`). Composite and alpha are unchanged (`multiply`, 255). Update its comment ("the 5-star ramp stop's own rgb").
- **Dark ember** (`HEAT_BLOOM_RGB [255,138,66]`): unchanged.
- Rewrite the doc comments on both stop lists. They say why each warm stop is what it is; the reason is now "saturated, from the pre-Fell temperature ramp, held to Fell's luminance rules".

## 2. Tokens (`frontend/src/index.css`): samples of the ramp at whole stars

| token | dark (~338 and the copy at ~694) | light (~537) |
|---|---|---|
| `--color-heat-3` | `#B0743A` → **`#C4883A`** | `#D2A06A` → **`#EDB54E`** |
| `--color-heat-4` | `#EB9B45` → **`#FFA544`** | `#D26D26` → **`#E86C20`** |
| `--color-heat-5` | `#FFC98E` → **`#FFD27A`** | `#A33A17` → **`#C43E10`** |

heat-1 and heat-2 are unchanged.

**Check by eye: the window pills and ticks** (`index.css` ~5036–5041 and ~5986): Worth it uses heat-5 and Maybe uses heat-4 as a 3px inset bar.

| Inset bar | Theme | Now (on the chip) | New (on the chip) |
|---|---|---|---|
| Maybe (heat-4) | Light | 2.91 | 2.63 |
| Worth it (heat-5) | Light | 5.47 | 4.29 |
| Maybe (heat-4) | Dark | 6.45 | 7.43 |
| Worth it (heat-5) | Dark | 9.70 | 10.22 |

The tier word carries the meaning, so the light Maybe bar dropping is acceptable, but flag it in the PR.

## 3. Copies outside the frontend
- **`landing/guide/guide.css:59`** (dark `.ramp`): `linear-gradient(90deg,#2B3A4B 0%,#34495F 30%,#4F6177 45%,#C4883A 50%,#CF8C36 55%,#FF9F40 72.5%,#FFB650 82.5%,#FFD27A 100%)`.
- **`landing/guide/guide.css:182`** (light `.ramp`): `linear-gradient(90deg,#B3C3D5 0%,#9DB0C5 30%,#8799B1 45%,#EDB54E 50%,#EFA340 55%,#EC7322 72.5%,#DE561A 82.5%,#C43E10 100%)`.
- **`landing/photocast.css:20`** (dark): `--heat-4:#FFA544;--heat-5:#FFD27A`. **Line 31** (light): `--heat-4:#E86C20;--heat-5:#C43E10`. Leave the `--verdict-*` tokens alone; they're a separate decision.

## 4. Tests: re-pin, and keep every rule
Measured with the repo's own rules (`reference/m.py`). Both themes pass:

| | Dark | Light |
|---|---|---|
| Luminance order | rises at every stop | cool stops fall; warm stops 3→5 fall |
| Worst text contrast, black or white (needs ≥ 4.5) | 6.3:1 | 5.2:1 |
| Warmth | none below 3★; all 3★ and up warm (saturation > 0.15, hue 15–60°) | same |
| Whole-star ΔE, deuteranopia and protanopia | 2→3 69, 3→4 17, 4→5 17 | 2→3 72, 3→4 16, 4→5 15 |

1→2 is about 6 in both themes, unchanged from today.

**Re-pin** the hexes and interpolations in:
- `themedRamp.test.js`. Light 5★ luminance (`light[7]`, line 60) changes from 0.109 to **0.152**.
- `scoreRamp.test.js` (stop list; `rampRgb(3)` → `[196,136,58]`; interpolation cases);
- `scoreRampEdges.test.js`, `MapViewStarFilter.test.jsx`, `windowFirstSpots.test.js`, `themedSets.test.js`, `themeRepaint.test.jsx`, `mapPeekSheetModel.test.js`;
- `lightPalette.test.js` and `heatFieldInkBloom.test.js` (the bloom rgb);
- `heatTokens.test.js`, `heatThumbPaint.test.js`, `heatFieldLocalPeak.test.js`, `auroraLit.test.js`, `MapViewHeat.test.jsx`.

`heatFieldLocalPeak.test.js` protects "the low stops stay visible over the land" and the local peak. Those stops are unchanged, but re-run it: the warm stops are brighter in light.

**Add one test per theme: the warm stops are saturated.** Each warm stop's CIELAB chroma must be ≥ 45 (the blend's lowest is 3★ dark at 52, light at 59). This guards against the tan and rust coming back. It needs a small `lab()` helper; if `test/` already has one, reuse it.

## 5. Look at it, don't just test it
Take before/after screenshots of each of these in both themes:
- **This week's thumbnails** on a Worth it day and a Maybe day (the owner's report);
- **the live map** at regional zoom and at street zoom (light's field settles to a lower opacity there, `LIGHT_HEAT_FLOOR`);
- **the legend**;
- **a 3★ badge**.

Put the pairs in the PR. The light Worth it thumbnail should read as a fire-orange core with a golden rim, with no brown.

## 6. User guide
- **No wording changes:** the guide's colour copy ("warmth starts at 3★…") still holds.
- **Retake screenshots** that show the heat field, legend or thumbnails, in both themes if the capture script does both. That's `map-*`, `this-week-*`, `quiet-days` and `ask-on-map`, with the existing capture script. The colour bars come from `guide.css` (§3).

## 7. Landing page
Retake the home page images that show the heat field (`map-phone.webp`, `field-map.webp`, `field-decide.webp`).

## 8. Docs and changelog
- `docs/design/fell-restyle/DECISIONS.md` D3: record the blend and why, linking `docs/design/heat-ramp-blend/`. Copy `comparison.html` and `comparison-1280.png` there.
- `changelog.d/<date>-heat-ramp-blend.md`:
  > "Warmer, clearer heat colours. Good spots now paint in saturated gold and fire orange (vermilion at the very best in the light theme) instead of tan and rust, so a worth-it morning looks worth it. Poor light keeps its calm blue-grey."

## Not in this change
- Dark's slight brown edge where a thin warm field meets the slate: that's warm-over-blue in the blur, not the stops.
- The `--verdict-*` palette.
