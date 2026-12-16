# Addendum: aurora, lit (16 Dec)

Chris: "a little bland, it's not lighting up my screen how it can light up the night sky."

He's right. Ranking by ink on a pale map is correct but lifeless: a strong night becomes a dark green
blot. This addendum **replaces decision 2 (the light ramp) and decision 3 (light viewlines)** in
`README.md` for the map. Decisions 1, 4 and 5 stand.

## A. The light-theme aurora map is a night island

When the map shows an aurora night, the map surface uses the **dark night basemap** in both themes, just as
the banner keeps its dark plate. The toolbar, legend, panel and header stay in the page's theme (light in
light). The aurora only happens at night, so showing it at night is honest, and it brings back luminance
as the ranking cue and the glow.

- The aurora field, bloom, viewlines and pins inside the map take their **dark** values in both themes,
  with the same scoping as the banner: re-declare the tokens on the map container while an aurora window is
  shown.
- No-data handling is the dark rule: unrated spots are omitted.
- The light ramp in `README.md` is no longer used on the map. The light `aurora`, `aurora-bright` and
  `aurora-strong-bright` values stay for aurora **chips and text on light surfaces** (the window control).

## B. A brighter top end (proposed for both themes; dark changes only with Chris's OK)

| Stop | Shipped dark | Proposed | Luminance | Text on it | Nearest warm ΔE76 (worst vision) |
|---|---|---|---|---|---|
| 1★ | `#384262` | `#3A4670` | 0.064 | white 9.17 | 78.9 |
| 2★ | `#2C5470` | `#245E80` | 0.099 | white 7.03 | 71.1 |
| 3★ | `#1F7F78` | `#14968A` | 0.238 | ink 5.08 | 40.6 |
| 4★ | `#3AC884` | `#23E3B2` | 0.585 | ink 11.2 | 16.0 |
| 5★ | `#76FFA0` | `#C2FFEC` | 0.890 | ink 16.3 | 32.6 |

- **Luminance rises strictly with score**, so brightness alone still ranks the field.
- **The top leans aqua so it can't be mistaken for "worth going".** Under deuteranopia and protanopia
  (Machado 2009, ΔE76, the repo's method), today's 4★ and 5★ greens are only **8.5** from the score ramp's
  peach `#FFC98E`, under the 10 the repo's tests require. The proposed stops are at least **16.0**. The
  night-glow violet `#8E86D6` is at least 32 away.
- **Bloom:** colour `rgb(60,240,190)`, starting at **4★** (today 3.4), wider: a 30 px blur at 60% plus a
  6 px core at 35%. This is tuned so the 5★ core stays mint and doesn't clip to white.

## C. Viewlines on the night island

Live: a cream `#EDF2F7` solid core. Forecast: cream, dashed 9/6. Both sit on a 6 px `#0E141B` casing, so
they read on the brightest 5★ glow (the cream core alone is 1.1:1 there today). There is no amber. This
adopts proposals D1 and D2 from `README.md` for the island; in dark they still need Chris's OK.

## D. The banner's curtain

- **Strong:** the plate gets a faint aurora curtain along its top edge: soft radial washes in the ramp's top
  colours, plus thin vertical rays, fading out by 96 px.
- **Moderate:** the curtain at half strength.
- **Motion:** only on a **live strong** alert, a slow horizontal drift of the rays (about 12 s per cycle),
  under the same gate as today's breathing. It is still under `prefers-reduced-motion`.
- **Measured over the curtain** (from the rendered pixels, worst case): pill text 5.08:1, the when-line
  5.56:1, title 13.2:1.

## Files

`Aurora Lit.html` and `screenshots/lit-1.png` to `lit-4.png`.
