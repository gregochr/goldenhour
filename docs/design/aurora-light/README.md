# Aurora in Fell's light theme

**Scope:** the aurora banner (card, strip, Lite, NLC sighting), the aurora heat field, the viewlines,
and the pins and chips, in the light theme. Dark mode is shipped and does not change unless Chris
agrees (proposals are in the last section, kept apart).

**Files:** `Aurora in Light.html` (the drawings: banner states, ramp, maps at zoom 7, 9 and 12),
`screenshots/`, and `measure/` (the Python used for every number below, so they can be re-run).

**Owner's priority:** the northern lights alert must be at least as noticeable in light as in dark.
It is louder in light (decision 1).

---

## Decisions

### 1. The banner keeps its dark plate: a night object on a light page

The plate stays `#241F33` in light. Against the light page it measures **14.6:1**, which makes it the
highest-contrast object on the This week screen, so the alert gets louder in light, never quieter.
A pale treatment (drawn as the rejected option) reads as one more card among white cards.

**Rule: the banner is a dark island.** Inside the plate, every aurora token resolves to its dark value,
whatever the page theme. That way the text, pill, meter, glow strip and thumbnail are exactly what
ships in dark, already measured (text on plate 6.0–14.1:1). Implementation: re-declare the aurora tokens
and the three ink tokens on the banner root (one CSS block, scoped to `.aurora-banner`, `.nlc-banner`,
and the Lite variant), rather than branching in components.

In light the plate edge (`#4A3F6E`) no longer separates anything. A shadow does that instead:
`0 2px 4px rgba(19,32,48,.10), 0 10px 28px rgba(19,32,48,.20)`.

**Moderate and strong are told apart without colour.** This was already true, and it stays:
- the level word ("Moderate" / "Strong");
- the lit length of the bottom edge: 62% against 92%;
- the Kp meter;
- on a live strong alert (Bz < −1 nT), the breathing motion.

**The one light-specific change is the breathing motion.** In dark it is a pale green glow
(`#76FFA0` at 45%). On a light page that glow measures 1.2:1, so it would vanish. In light the breath is a
**4 px ring** in light `aurora` (`#004C34` at 55% at the peak, 9.2:1 against the page). It uses the same
3.2 s ease-in-out timing and is still off under `prefers-reduced-motion`.

The **Lite** banner and the **NLC sighting** banner use the same plate and the same dark-island rule. NLC
keeps its violet accent (the night-glow family `#8E86D6`, with `#BFB6E8` text at 8.4:1 on the plate), never
aurora green.

**Prominence otherwise:** no change to size, placement, order or wording.

### 2. The heat field ramp in light: five stops, ranked by ink

On a pale map, a higher score means **more ink**: luminance falls steadily from 1★ to 5★. It falls
under normal vision and under the deuteranopia and protanopia simulations alike (L\* 47.5 → 40.1 → 33.9
→ 27.9 → 17.9 typical; 46.6 → 17.0 deuteranopia; 48.5 → 19.0 protanopia). The hue walks from slate blue
through teal to deep aurora green.

| Score | Light | vs land | vs sea | Pin text |
|---|---|---|---|---|
| 1★ | `#5A7486` | 3.82 | 3.31 | white 4.91 |
| 2★ | `#206776` | 5.01 | 4.34 | white 6.44 |
| 3★ | `#005A56` | 6.29 | 5.45 | white 8.11 |
| 4★ | `#004C34` | 7.84 | 6.79 | white 10.08 |
| 5★ | `#003410` | 10.90 | 9.44 | white 14.01 |

**1★ stays apart from "no data".** No data is the basemap showing through, and 1★ clears 3:1 against
both land and sea. So in light, a poor night never looks the same as no data. In dark this is not the
case (1.10:1), which is why dark omits unrated spots.

**This holds only if the field's core is painted opaque.** Painted at 92% opacity, 1★ falls to 3.35:1
on land and 2.95:1 on sea, and the 3:1 rule breaks. In light, alpha may fall only in the feather at
the field's edge, where it fades to no data. The kernel's coverage-to-alpha mapping needs a light-theme
setting for this.

**No glow in light.** The additive bloom clips to white on a pale map. The deepest green already marks
the best ground, and the bloom stays dark-only.

**Kept apart from colours it must never be confused with.** Measured with ΔE76 under the Machado 2009
simulations, the repo's own method (`topicPalette.test.js`):
- the nearest warm colour (sun `#9A5500`, best ring `#B86E12`, verdict `#A14A0A`, go `#F2A94B`, and the
  light score ramp's top three stops) is **19.4** away;
- the night-glow violet `#8E86D6` is **29.1** away;
- adjacent stops are at least 6.2 apart (1★ to 2★ under protanopia). The shipped dark ramp's tightest
  pair is 5.4.

### 3. Viewlines in light

Each line is a **dark core on a 6 px white casing**. The core clears 3:1 against the basemap and the
casing clears 3:1 against any ramp fill, so the line always reads, whatever is underneath it.

| Line | Core | Pattern | Core vs land / sea | Casing vs ramp 1 / 5 |
|---|---|---|---|---|
| Live | `#132030` (ink) | solid, 2.5 px | 12.80 / 11.08 | 4.91 / 14.01 |
| Forecast | `#4A5A6D` (ink-2) | dashed 9/6, 2.5 px | 5.49 / 4.76 | 4.91 / 14.01 |

Neither line uses amber. Warm colours mean "worth going" and are not the aurora's. Live and forecast
are told apart by the dash, not by colour.

**Banner thumbnail stroke:** the thumbnail sits inside the dark island, so in light it takes pale cream
`#EDF2F7`, dashed 4/3, 1.2 px. That is 15.5:1 on the thumbnail's `#151B1A`, against 8.0:1 for today's
amber `#E0A542`. (Doing the same in dark is proposal D1.)

### 4. Pins and chips

**Every light stop takes white text** (4.91:1 at 1★, rising to 14.01:1 at 5★). Because luminance is
monotonic, every interpolated fill in between does too, so `readableInkOn()` will always pick white in
light. Pins get a **2 px white ring** to separate them from a field of the same colour.

The window control's aurora chip, on light surfaces:

| Use | Value | Contrast |
|---|---|---|
| Moderate accent | `#004C34` | ≥ 8.33 |
| Moderate text | `#00683F` | ≥ 5.69 on bg, surface and chip |
| Strong accent | `#003410` | ≥ 11.58 |
| Strong text | `#003D17` | ≥ 10.33 |

Strong is darker than moderate, in keeping with "more ink means more aurora".

### 5. Prominence

The banner is the most prominent object on the light screen (decision 1). Placement, size, order and
copy stay as they are. The one motion change is the breath, which becomes a dark ring in light
(decision 1).

---

## Token table

Dark values are as shipped. Light values were measured against:
- bg `#F2F5F8`, surface `#FFFFFF`, chip `#E5EAF0`;
- the light basemap: land `#E3E3E1` and sea `#CED5DA`, both **estimates** of Esri World Light Gray (see
  "Before shipping").

Fills are judged at 3:1 and text at 4.5:1.

| Token | Dark | Light | bg | surface | chip | land | sea | Used for |
|---|---|---|---|---|---|---|---|---|
| `aurora-ramp-1` | `#384262` | `#5A7486` | 4.49 | 4.91 | 4.06 | 3.82 | 3.31 | Field 1★, pin fill |
| `aurora-ramp-2` | `#2C5470` | `#206776` | 5.88 | 6.44 | 5.32 | 5.01 | 4.34 | Field 2★, pin fill |
| `aurora-ramp-3` | `#1F7F78` | `#005A56` | 7.39 | 8.09 | 6.68 | 6.29 | 5.45 | Field 3★, pin fill |
| `aurora` | `#3AC884` | `#004C34` | 9.21 | 10.08 | 8.33 | 7.84 | 6.79 | Field 4★, pin fill, moderate chip accent, breathing ring |
| `aurora-strong` | `#76FFA0` | `#003410` | 12.81 | 14.01 | 11.58 | 10.90 | 9.44 | Field 5★, pin fill, strong chip accent |
| `aurora-bright` | `#8CE6B6` | `#00683F` | 6.29 | 6.88 | 5.69 | 5.35 | 4.64 | Moderate text on light surfaces |
| `aurora-strong-bright` | `#A8FFC4` | `#003D17` | 11.42 | 12.50 | 10.33 | 9.73 | 8.43 | Strong text on light surfaces |
| `aurora-plate` | `#241F33` | `#241F33` | 14.55 | 15.92 | 13.16 | 12.39 | 10.73 | Banner plate, unchanged (the dark island) |
| `aurora-plate-edge` | `#4A3F6E` | `#4A3F6E` | — | — | — | — | — | Unchanged; in light the shadow separates |
| viewline live | `#EDF2F7` | `#132030` | 15.03 | 16.45 | 13.59 | 12.80 | 11.08 | Solid core on a white casing |
| viewline forecast | `#FF9900` | `#4A5A6D` | 6.45 | 7.06 | 5.84 | 5.49 | 4.76 | Dashed core on a white casing |
| viewline thumbnail | `#E0A542` | `#EDF2F7` | — | — | — | — | — | Inside the plate: 14.14 on plate, 15.49 on the thumbnail |

The `-bright` tokens mean "the text-safe variant". In light that variant is darker, not brighter.
Inside the banner the dark values apply (decision 1), so a light `-bright` value never reaches the plate.

## Before shipping

1. **Sample the real basemap.** This session could not fetch Esri tiles, so land and sea are estimates.
   Ramp 1★ keeps 3:1 as long as the darker of land and sea has luminance ≥ 0.592 (about `#CACACA`). If
   the sampled sea is darker than that, darken `aurora-ramp-1` and re-run `measure/check.py`.
2. **Tests to add** (the light twin of the dark ramp's tests):
   - light L\* strictly decreasing under normal, deuteranopia and protanopia;
   - 1★ ≥ 3:1 against both sampled basemap colours;
   - white text ≥ 4.5:1 on every stop;
   - ≥ 10 ΔE76 from every warm token and from `#8E86D6` under all three visions;
   - the viewline core ≥ 3:1 on the basemap and the casing ≥ 3:1 on every stop.
3. **Light field core opaque, bloom off** (decision 2).

---

## Proposed dark changes (separate: dark only changes if Chris agrees)

- **D1. Take amber off the forecast viewline and the thumbnail.** `#FF9900` and `#E0A542` are the warm
  "worth going" family, which Fell reserves. Proposal: the forecast line becomes pale cream `#EDF2F7`,
  dashed (the dash already tells it from live), and the thumbnail stroke becomes cream too. Light
  already does this.
- **D2. Give the dark viewline a casing.** Live cream on the 5★ green field measures 1.12:1, so the line
  disappears exactly where the aurora is strongest. A 5 px `#0E141B` casing under the cream core fixes
  it, mirroring light's white casing.
- **D3. Optional: separate the dark ramp's 1★ and 2★ further.** They are 5.4 ΔE apart under
  deuteranopia, the tightest pair in either theme. Low priority: the two lowest scores matter least on
  an aurora night.
