# "Lit end" place labels (plan)

*Superseded 2026-12-30 by `golden-labels-plan.md`: the colours follow the map's golden heat again, the filled lit end is gone and
the tide speaks through its glyph only.*

Status: **chosen by the owner 2026-12-28.** The handoff is `docs/design/lit-end-labels/` (`HANDOFF.md`, `place-label.css`,
the exact values, and `reference.html`). It replaces the diamond, circle, half circle and bar of
`verdict-words-plan.md` phase 3. One PR, frontend and docs only, no flag. The owner sees phone screenshots before the merge.

*Amended 2026-12-29 (`verdict-green-plan.md`): the colours are now grey, amber and green, and a Standout label is green all
over with no mark inside it, replacing the flipped plate and the amber and orange pair described below.*

## 1. What changes

The light fills more of a label as the rating improves: Poor a flat grey dash and a quieter name, Maybe a thin amber
sliver, Worth it a solid orange end with an orange edge and a bold name, Standout the whole label flipped. Each word has
**one fixed colour**. The heat field keeps its own ramp and does not change.

## 2. Decisions

1. **Tokens, not selectors.** A component rule never gets a `[data-theme]` selector here, so the handoff's light block becomes
   token values in `index.css` (dark `@theme`, the light block, the night island). Reused because they are equal in both
   themes: page `--color-bg`, edge `--color-edge`, selected ring `--color-home`, the flipped label's ink and border
   `--color-bg`. The rest are new, named `--color-rate-*`.
2. **Who wears it.** Ordinary place labels and stood-down place labels, through a new class `wf-plabel` beside
   `wf-maplab-chip`. The base class keeps what every chip shares (position, pointer, focus, fades). Ask's numbered picks and
   the big-seas chips keep their own plates **exactly as they are** (`PICK_DOT_PX` is 25 and measured from their padding).
3. *(Amended 2026-12-29: nights now speak words too, `night-words-plan.md`, so an aurora or astro label wears its word's
   style with no stars, green on an aurora night and never Standout on an astro one. What follows now applies to past
   windows only.)* **Nights and past windows** speak stars, so a rated label there has no word: it takes the same plate and keeps its 5px ramp
   swatch and its stars. The not-rated ring, the outside cross and the stood-down style are the same on every window.
4. **Order inside a label**: mark, topic badge, name, stars (past windows), wave, tick, bookmark, rated badge. The accessible name does
   not change.
5. **Height** is a `min-height`, not a `height`: the app's topic badge is 18px and must not cross the label's edge.
6. **Hover** draws the selected ring, as today. A selected or hovered label whose tide does not suit it returns to full strength, as
   today. The name takes the stronger colour under a tide miss for Poor **and** for a place not rated yet, which has the same quiet name.
7. **The bookmark** on a label takes the label's own ink (as the handoff draws it): the purple is about 2:1 on a flipped label.
8. **The warning fade stays on the parts** (plate, edge, mark, icons), because axe counts opacity in contrast. A Standout
   stays flipped while faded: its plate is 65% of the flip fill and its name keeps the flip ink, which holds 4.5:1 on the page in both themes.
9. **Forced colours** remove backgrounds, which are all these marks are: the marks are drawn in `CanvasText`, and a Standout is a
   `CanvasText` plate with `Canvas` ink, so all four still differ.
10. **One small mark**, `shared/VerdictMark.jsx`, a 16px (1rem) box, takes only a rating and the window's kind. `RampMark` existed to look up a ramp colour
    and is deleted. ⚠️ Deviation from the
    design's rem values: the small mark's box, shapes and margins are px (the same numbers at a 16px root), because the
    text beside it is px-sized and a rem mark alone would double at a 200% root and clip in the This week bar. Map
    labels keep em on 0.625rem, so there the mark and name scale together. It is used by the map's key, the rating filter, the place card's window row, the region panel, the best place's word,
    Ask's picks (card, facts and numbered map pick), and everywhere `MarkedRating` and `WordPill` already draw a mark.
11. **The `○` beside "Worth it" in the map's top bar is the "Also good" pick** (`PICK_TEXT` in `WindowControlParts.jsx`; `◎` is Best bet),
    not a rating. It stays.
12. **The filter keeps its three floors** (Any, Maybe and up, Worth it). The handoff's four buttons are a drawing of the mark, not a new filter.
13. **Label sizes are measured from the DOM**, so the placer has no width to update. A bold Worth it name needs the font's 700 weight.

## 3. Checks

- The rating-to-style mapping and the combined states (vitest); contrast of every name on its plate, at full strength, at 72% over the
  heat field's colours, in both themes; the tokens' light and night values (`lightTokens.test.js`).
- The browser: `reference.html` beside the app's own markup; a quiet and a busy 390px map in dark and light with no label overlapping
  another; 200% text.
- Guide text (`reading-the-forecast.html`), the screenshots list, `screen-spec.md` and `reference/map-tab.md`.

## 4. What the plan review added (2026-12-28)

1. The warning fade's selectors are about (0,9,0) and set the name to `--color-ink-2`, which is 1.18:1 on a faded flipped plate. The
   Standout has its own versions of the plate and name fades; every label fades its `border-color` (there is no inset ring any more); the
   new mark and the ✓ join the .3 list.
2. `.wf-maplab-chip-n`, the stars and the stood-down cause set their own size, weight and ink. Inside `.wf-plabel` they inherit, or the bold,
   the flipped ink and the 200% text never reach the name. `.wf-bookmark` and the tide-miss wave need the same care.
3. Hover, selected and stood-down hover have explicit `.wf-plabel` rules: the base hover plate would un-flip a Standout.
4. The focus outline sits outside the label (`outline-offset: 2px`): inset, it is 1.9:1 on a dark-mode Standout.
5. `controlsStandard` accepts no `em` radius. Plates use `999px`; the drawn mark shapes are declared once each and the two "data marks"
   allowlist counts go up with a reason.
6. The stronger name colour under a tide miss applies to every quiet name: Poor, not rated, outside.
7. The topic dim (.5) and Ask's fade (.25) are the app's existing fades and stay, like the warning's. Quiet names take the stronger
   colour under the topic dim so it is no less readable than before.
8. On a pressed filter button (a pale fill in dark) the marks take a 1px `currentColor` rim: the orange is 1.8:1 there.
9. The 16px mark must not make a line taller: it carries a small negative `margin-block`.
10. The width now depends on the rating and the 700 weight, so labels re-measure when `words` changes and when the fonts finish loading. The cascade
    tests load the `wf-plabel` rules too. Label rules live in `map.css`; only the tokens and the small mark are in `index.css` (entry budget).
