# Golden labels: the rating marks follow the map (2026-12-30)

Owner's decision, 2026-12-30, after seeing mock-ups on the real map: **the labels go back in line with the map's golden heat, and the
filled "lit end" on the left goes** ("looks like an arbitrary blob"). Chosen: option 2, "edge and tint". It replaces the green of
`verdict-green-plan.md` and the lit end of `lit-end-labels-plan.md`. The heat ramp does not change. Display only: no rating, band, prompt
or verdict word changes. One PR, frontend and docs, no flag.

Why: the heat and the always-visible legend bar said "Worth it" in amber while the labels said it in green and used amber for Maybe; a
Standout with the wrong tide looked worse than a plain Worth it; a suitable tide replaced the Worth it edge.

## 1. The label: it fills up as the rating improves

| Word | Plate | Edge | Name |
|---|---|---|---|
| Poor | as today | grey (`--color-edge`), as today | grey, medium |
| Maybe | as today | `rate-mark-maybe` | ordinary ink, medium |
| Worth it | **opaque** tint: `rate-mark-worth` about 36% mixed into `--color-bg` | `rate-mark-worth` | strong ink, bold |
| Standout | solid `rate-flip-fill` | the page colour | the page colour, bold |

Rated labels, and ruled-out ones, draw **no mark element**. *Not rated yet* keeps its ring and *outside your sub-regions* its cross: without
them both would look like Poor. A past window keeps its swatch and stars. Padding is even (about `0 0.6em`) where there is no mark.
The mix must be with `--color-bg`, never `transparent` (the heat field would show through).

## 2. Starting values (tune only to meet contrast; report any change)

| Token | Dark and night island | Light |
|---|---|---|
| `rate-mark-maybe` | `#C4883A` | `#B07A1C` |
| `rate-mark-worth` | `#FF9F40` | `#D9601A` |
| `rate-flip-fill` | `#FFD27A` | `#C43E10` |
| `verdict-5` (words) | `#FF9F40` | `#B8430F` |
| `verdict-4` (words) | `#C4883A` or a little lighter | `#94580E` |

`flip-fill` no longer equals `mark-worth`. All stay literals in all three theme blocks. Names 4.5:1, edges and marks 3:1 against their
plate, words 4.5:1 on every surface they sit on. The place card's pill in words keeps the page colour as ink, so light `mark-worth` needs a
darker mix there; Standout's pill takes `flip-fill`. Light `flip-fill` must stay visibly apart from the Met Office red chip.

## 3. The tide speaks through its glyph only

- No teal outline on a suited label, and no fading or recolouring of an unsuited one: delete the `[data-tide='match']` edge rules, the
  `.72` miss opacity (and its hover and selected undo), the pale Standout miss, and the quiet-name colour under a miss. `data-tide` stays:
  the glyph's colour reads it. The glyph keeps 3:1 on every plate, the new tint and gold included (`tide-*` tokens may need new values).
- The other fades stay as they are: Ask, topic, warning lens. The lens's faded Worth it must fade its tint too, and its pale Standout stays.
- Words that say spots are dimmed are now false: the phone Tide button (`High · 1 dim`), the strip (`N of M coastal spots are dimmed — …`),
  its accessible text and `TIDE_UPSELL_BODY`. New wording: `High · 1 off`; `N of M coastal spots need different water — …` (adapt the clause
  so it does not say it twice); "…and see which coastal spots need different water." Search for any other.

## 4. The small mark (`.wf-rmark`)

A miniature of the label, same 16px box: Standout a solid pill, Worth it a tinted pill with its edge, Maybe a hollow pill with its edge, Poor
the grey dash as today. In forced colours the four, and the labels, must still differ without colour (for example solid, thick edge, thin
edge, dash or dashed edge). Aurora nights keep their own greens by the same one rule, `data-night="aurora"`; the tint follows its tokens.

## 5. Unchanged

The heat ramp and legend bar, past windows, Met Office colours, big-seas chips, Ask pick plates, accessible names, label order and
placement rules (labels get narrower; the measuring pass handles it).

## 6. Tests, gates, docs

- Update the suites that pin the old look (`litEndLabels`, `tokenContrast`, `nightMarkContrast`, `verdictToneSurfaces`, `warningLensCascade`,
  `mapTopicDimCascade`, `landingGuideKeys`, `landingSiteContrast` and others found by running), stating the new rule, never just deleting.
- New cases: no mark element for 1 to 5 and ruled-out, ring and cross kept; a miss and a match leave plate, edge, ink and opacity equal to the
  same label with no tide; the tint is opaque; the four differ in forced colours.
- Docs: `screen-spec.md`, `reference/map-tab.md`, a "superseded" line in the two older plans, the guide's colour sentences and example chips
  if they show the marks (read `website-editorial-guide.md` first), `landing-screenshots-to-replace.md`, and a `changelog.d/` entry.
- The frontend's five gates, `check:entry`, the changed-lines check, then real-browser pictures at 390px, dark and light, for the owner.

## 7. Plan review corrections (2026-12-30): these win over the sections above

**Values** (computed; every pair passes). `rate-tide-edge` has no users left: delete it from all blocks.

| Token | Dark and night island | Light |
|---|---|---|
| `rate-mark-maybe` | `#C4883A` | `#A06C12` |
| `rate-mark-worth` | `#FF9F40` | `#C24E0E` |
| `rate-tint-worth` (new) | `#654628` | `#E6CABB` |
| `aurora-tint-worth` (new; the `data-night` rule swaps it in) | `#165F51` | `#B3D0C8` |
| `rate-flip-fill` | `#FFD27A` | `#C43E10` |
| `verdict-5` | `#FF9F40` | `#B8430F` |
| `verdict-4` | `#D69A48` | `#94580E` |
| `rate-tide-off-flip` | `#566676` | `#C5CFD8` |

`rate-tide-wave`, `rate-tide-off` and `rate-tide-wave-flip` keep their values. The tint is a **literal token**, not a `color-mix` at `:root`,
which would miss the night island and the aurora swap.

1. **Warning lens.** Its generic rule outranks the marks and would make Poor, Maybe and Worth it look the same. Add per-mark rules: Worth it
   an opaque tint of about 15% with its edge at 50%, Maybe its edge at 50%, names in `ink-2` (4.5:1). Delete the dead miss `opacity: 1` rule.
2. **Topic dim (.5).** A dimmed Worth it takes `--color-bg` as its plate, so its name is no less readable than today.
3. **A miss with no direction** (`shortfall` null) draws the same plain wave as an untimed match, and only colour would part them now: draw
   an up-and-down arrow in the slot for a miss with no shortfall, wherever `TideWave` is told the tier.
4. **Forced colours.** `.wf-rmark`: Maybe and Worth it get a `Canvas` fill with a thin or thick `CanvasText` border. Rewrite the label block,
   which styles marks that no longer exist.
5. **The small Maybe mark** has an opaque `--color-bg` fill (it sits on a pressed Filters segment).
6. **The place card pill** (and the List badge): solid means Standout only. Worth it takes the label's look (the tint
   plate, a `rate-mark-worth` edge, `rate-name-worth` ink), Maybe the page colour with an amber edge and `rate-name-maybe`,
   Poor and ruled out the page colour with a `--color-edge` edge and `rate-name-poor`; Standout stays solid `flip-fill`
   with page ink. On the place card and the Plan a
   shoot card the word `Standout` beside the pill draws no small mark. The edge is an inset shadow (no size change); forced colours use inside outlines. Stars unchanged.
7. **Copy.** The strip: `N of M coastal spots need different water: K of them want high water` (`needs` for N 1, `wants`
   for K 1); when all want the same, `N of M coastal spots need high water instead` (`needs` for N 1). Low and mid alike. Guide: `reading-the-forecast.html` 39, 43, 140 and `map.html` 131, 138, 139, 184. Alt text of old
   captures (`map.html` 123, 136) changes only with new captures: list them. `landing/photocast.css` 18-20, 31 and `landing/README.md`
   205-207 hard-code the green. Comments that say green: `movement.js`, `VerdictMark.jsx`, `RatingPill.jsx`, `WindowControlParts.jsx`,
   `MapLabelChips.jsx`, `index.css`.
8. **Accepted.** Light Standout is close to the Met Office red, and dark Worth it to its amber: a warning chip always carries its words.
