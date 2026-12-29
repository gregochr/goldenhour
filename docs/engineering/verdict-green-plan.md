# Grey, amber, green: the rating colours (2026-12-29)

Owner's decision, 2026-12-29: **Poor grey, Maybe amber, Worth it green, Standout green all over.** It replaces the amber and orange pair of
`lit-end-labels-plan.md`, which were too close to tell apart at a glance, and the flipped Standout, which read as a different kind of label
and weaker than Worth it. Display only: no rating, band, prompt or word changes. One PR, frontend and docs, no flag. The owner sees phone
screenshots of a busy and a quiet map before the merge.

Red for Poor was considered and rejected: most places are Poor on most days, and red already means a Met Office warning here.

## 1. Values

| Token (`--color-rate-*`) | Dark and night island | Light |
|---|---|---|
| `mark-maybe` | `#D9A03F` | `#A46D0E` (as today) |
| `mark-worth` | `#8CCB5E` | `#377019` |
| `flip-fill` (Standout's plate) | the same value as `mark-worth` | the same |
| `flip-mark` (the small mark's inner shape) | `#0E141B` | `#F2F5F8` |
| `tide-wave-flip` | `#07505F` | `#B5E4F3` |
| `tide-off-flip` | chosen to hold 3:1 on the green | the same |

Names keep 4.5:1 and marks 3:1. Measured: Standout name on its plate 9.5 dark, 5.5 light.

## 2. Decisions

1. **The pattern:** more of the label fills as the rating improves: dash, bar, end, whole. A Standout **map label** has no separate mark: the
   whole plate is the light, with its name in the page colour, bold. Its border stays the page colour, so it stands clear of the heat field.
2. **The small 16px mark** keeps its four shapes. Standout is a green plate with the inner shape in the page colour, so it
   differs from Worth it without colour. The filter's rim on a pressed button stays, if the green still needs it.
3. **A faded Standout** (the warning lens, and a tide that does not suit) is a pale plate: 35% green over the page, with the name in
   `--color-ink`. Page ink on faded green is 2.8:1 in light. For the tide miss this replaces the label's .72 opacity, which would take the
   same name to 3.3:1. Selected, hovered or focused, it returns to full strength. Ask's .25 and the topic's .5 fades are unchanged.
4. **Aurora nights** keep their own aqua green and teal, by the same single rule. It now swaps `mark-maybe`, `mark-worth` and `flip-fill`
   (to the aurora Worth it green); `aurora-flip-mark` has no use left and goes. In light the two greens are nearly alike, which is accepted:
   green means Worth it everywhere.
5. **Unchanged:** the heat field's ramp, past windows' stars and swatches, the place card's rating pill, Met Office colours, the go button, tide
   colours elsewhere, every word and accessible name, the forced-colours drawing (a Standout label is still a `CanvasText` plate).

## 3. Tests and gates

- Contrast in both themes: every name and mark on every plate it can sit on, faded states included; the tide wave on the green at 3:1.
- Tokens: dark equals the night island; `flip-fill` equals `mark-worth` in each theme; the aurora rule swaps exactly its three tokens.
- The cascade: a faded Standout's plate, ink and opacity under the lens, a tide miss, both together, a topic, Ask, hover and selection.
- A Standout label draws no mark element; the other marks still differ by shape.
- The frontend's five gates, and the browser at 390px in dark and light, busy and quiet, with the selected ring seen on a Standout.

## 4. Docs

`screen-spec.md`, `reference/map-tab.md`, one amended line in `lit-end-labels-plan.md` and `night-words-plan.md`, the guide's
`reading-the-forecast.html` colour sentences, and `landing-screenshots-to-replace.md` (every picture showing a rating mark needs
retaking; they are not retaken in this PR).
