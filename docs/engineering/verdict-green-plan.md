# Grey, amber, green: the rating colours (2026-12-29)

*Superseded 2026-12-30 by `golden-labels-plan.md`: the colours follow the map's golden heat again, the filled lit end is gone and
the tide speaks through its glyph only.*

Owner's decision, 2026-12-29: **Poor grey, Maybe amber, Worth it green, Standout green all over.** It replaces the amber and orange pair of
`lit-end-labels-plan.md`, which were too close to tell apart at a glance, and the flipped Standout, which read as a different kind of label
and weaker than Worth it. Display only: no rating, band, prompt or word changes. One PR, frontend and docs, no flag. The owner asked for it
to merge once everything passes (2026-12-29) and gets phone screenshots of a busy and a quiet map.

Red for Poor was considered and rejected: most places are Poor on most days, and red already means a Met Office warning here.

## 1. Values

| Token (`--color-rate-*`) | Dark and night island | Light |
|---|---|---|
| `mark-maybe` | `#D9A03F` | `#A46D0E` (as today) |
| `mark-worth` | `#8CCB5E` | `#377019` |
| `flip-fill` (Standout's plate) | the same value as `mark-worth` | the same |
| `tide-wave-flip` | `#07505F` | `#B5E4F3` |
| `tide-off-flip` | holds 3:1 on the full green (selected, hovered, focused) | the same |
| `--color-verdict-5` (the words Worth it, Best bet) | `#8CCB5E` | `#377019` |
| `--color-verdict-4` (the word Maybe) | an amber near `#E0AD52` | `#94580E` (as today) |

`flip-fill` is a literal in all three theme blocks: a `var()` alias resolves at `:root` and misses the night island. Names keep 4.5:1 and marks 3:1. Measured: Standout name on its plate 9.5 dark, 5.5 light.

## 2. Decisions

1. **The pattern:** more of the label fills as the rating improves: dash, bar, end, whole. A Standout **map label** draws no mark: the
   whole plate is the light, its name bold in the page colour, padded evenly (`0 0.5em`). Its border stays the page colour, so it stands
   clear of the heat field. `ChipMark` decides by the label's own `data-mark`, never by a rating of 5: an astro 5 is Worth it and keeps its end.
2. **The small 16px mark**: Standout is a solid green pill, 16 by 10, with no inner shape, so it differs from Worth it's 13px end without
   colour and matches the label the key explains. `flip-mark` has no use left and goes, with `aurora-flip-mark`. The filter's rim on a
   pressed button stays (the green is 1.7:1 there in dark).
3. **A faded Standout** (outside the warning lens's area, or a tide that does not suit) is a pale **opaque** plate:
   `color-mix(in srgb, var(--color-rate-flip-fill) 35%, var(--color-bg))`, name in `--color-ink`, wave in `--color-ink-2`. Mixed with
   `transparent` the heat field shows through and the name falls below 2:1. For the tide miss it replaces the label's .72 opacity:
   exclude `[data-mark='standout']` from the .72 rule and write **no** `opacity: 1`, which would outrank Ask's .25. The pale rule is guarded
   against Ask, selected, hover and keyboard focus, which return to the full green. The topic's .5 still applies.
4. **A Standout whose tide suits** keeps the page-colour border with the teal line outside it: teal straight on the green is 1.9:1.
5. **Aurora nights** keep their own aqua green and teal by the same single rule, which now swaps `mark-maybe`, `mark-worth` and `flip-fill`
   (to the aurora Worth it green). In light the two greens are nearly alike, which is accepted: green means Worth it everywhere.
6. **The verdict words follow the marks**, by the values of `verdict-5` and `verdict-4`, or an orange "Worth it" would sit beside a green
   mark. Those tokens also colour three things that are not Maybe: "Also good", a rise in the forecast and the "better window" link take
   `verdict-5` instead of the amber. A tint behind a verdict word is a tint of that word's colour. No word changes.
   The window pill's edge bar and the stepper ticks draw the served tier as a fill, so they take the marks' colours too
   (`rate-mark-worth` green, `rate-mark-maybe` amber), not the score ramp.
7. **The place card's rating pill, in words,** takes the same colours (grey, amber, green; aurora's on an aurora night) with a readable ink,
   and so does the ruled-out pill. With stars, on a past window, it stays on the score ramp. The map's List card badges its
   word by the same rule (it lists only windows still to come, so it never shows stars).
8. **Unchanged:** the heat field's ramp, past windows' stars and swatches, Met Office colours, the go button, tide colours elsewhere,
   every word and accessible name, the forced-colours drawing.

## 3. Tests and gates

- Contrast in both themes: every name and mark on every plate it can sit on, faded states included; the tide wave on the green at 3:1.
- Tokens: dark equals the night island; `flip-fill` equals `mark-worth` in each theme; the aurora rule swaps exactly its three tokens.
- The cascade: a faded Standout's plate, ink and opacity under the lens, a tide miss, both together, a topic, Ask, hover and selection.
- A Standout label draws no mark element (AURORA 5 none, ASTRO 5 keeps its Worth it end); the other marks still differ by shape.
- `docs/design/lit-end-labels/place-label.css` is the design's source for the token test: this plan's table replaces it for the changed values.
- The frontend's five gates, and the browser at 390px in dark and light, busy and quiet, with the selected ring seen on a Standout.

## 4. Docs

`screen-spec.md`, `reference/map-tab.md`, one amended line in `lit-end-labels-plan.md` and `night-words-plan.md`, the guide's
`reading-the-forecast.html` colour sentences (lines 39, 43) and its example verdict chips, and `landing-screenshots-to-replace.md` (every picture showing a rating mark needs
retaking; they are not retaken in this PR).
