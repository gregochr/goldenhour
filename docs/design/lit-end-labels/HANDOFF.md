# PhotoCast: "Lit end" place labels

Build this design for the ratings on the map's place labels. Chris chose it on 28 December 2026. It replaces the 9px diamond, circle, half circle and bar.

## What is in this folder

| File | Use |
|---|---|
| `place-label.css` | The styles and exact values, dark and light. The source of truth. |
| `reference.html` | Every rating and state, live, using that CSS. Open it in a browser and compare. |
| `screens/` | Pictures of the approved design on the four real maps, the states, the small mark and 200% text. |
| `original-brief.md` | The brief the design answers, including what is fixed. |

If a picture and the CSS disagree, follow the CSS.

## The idea

The light fills more of the label as the rating improves.

| Word | Stars | Label |
|---|---|---|
| Poor | 1 or 2 | Flat grey dash, quieter name, no warm colour |
| Maybe | 3 | Thin amber sliver |
| Worth it | 4 | Solid orange end, orange edge, bold name |
| Standout | 5 | The whole label flips: light in dark mode, dark in light mode |

Keep the app's existing mapping from score to word. This changes display only.

## Before you start

Read the current label code, the shared mark component and the theme setup. Then settle these:

1. **Theme switch.** The CSS uses dark values by default and light values under `[data-theme="light"]`. Change that selector to whatever the app already uses.
2. **Colour tokens.** Reuse the app's existing tokens where the value is the same. Add new ones only for values that are missing.
3. **Class names.** The `pc-` names are suggestions. Follow the codebase's own conventions.

## Build

### 1. Map label

- Markup: mark, then hot topic badge if any, then name, then trailing icons (tide wave, tick, bookmark).
- Keep the existing label positioning, collision handling and tap behaviour.
- Re-measure label sizes if the collision code has hard-coded ones. Against the old labels, Maybe is about 5px narrower and Worth it about 2px wider. Worth it is 19px tall, the others 18px.
- Each word now has one fixed colour. Stop colouring the mark by exact score. The glow keeps its own scale and does not change.
- Sizes are in `em`, so the mark grows with the name. Do not convert them to `px`.

### 2. States

| State | Treatment |
|---|---|
| Selected | 1.5px blue-grey ring, 1px clear of the label |
| Tide suits the place | Teal edge replaces the rating's edge, teal wave after the name |
| Tide does not suit it | Whole label at 72% opacity, grey wave. Poor uses a stronger name colour here to keep its contrast |
| In your plan | Tick after the name |
| Saved place | Bookmark after the name |
| Hot topic | **Keep the app's existing badge**, between the mark and the name. The flame in the pictures is a stand-in |
| Outside a selected weather warning | **Keep the app's existing fade.** The 45% in the pictures is a guess, so it is not in the CSS |
| Not rated yet | Small hollow ring |
| Outside the reader's areas | Small grey cross |
| Stood down | Dotted border, hatched mark |

States combine: a selected label with a suitable tide shows both the teal edge and the ring. Keep the app's existing wave, tick and bookmark icons if it has them, and take only the colours from the CSS.

### 3. Small standalone mark

One shared component, in a 16px box so words line up beside it. Use it in all of these:

- the map's key
- the rating filter buttons
- the row of upcoming sunrises and sunsets on a place's card
- the region panel
- the "best" place's word
- Ask PhotoCast's picks

Do not draw it as a small pill with a filled end. That was tried and looked like an on/off switch.

The bar at the top of the map shows a small ring in a pill beside "Worth it". Check what it means. If it is a rating mark, replace it too. If not, leave it alone.

### 4. Clean up and documentation

- Ship it outright, with no feature flag.
- Remove the old mark shapes, their styles, score-to-mark-colour code, tests and any helper nothing else uses.
- Update the user guide pages and the landing page, including any screenshots or keys showing the old marks.

## Do not change

- The four words and what they mean. The word is still spoken to screen readers, and marks are hidden from them.
- The glow, and the rule against grouping places into clusters.
- ★ means the best place and ✓ means a planned place.
- Aurora, astro and past sunrises and sunsets keep number stars.
  *(2026-12-29: aurora and astro nights now speak words and wear these marks, green on an aurora night;
  see `docs/engineering/night-words-plan.md`. Past sunrises and sunsets still keep stars.)*
- No red for Poor.

## Done when

- [ ] The four ratings match `reference.html` in dark and light.
- [ ] Every state above works on every rating, including selected with a suitable tide.
- [ ] Names have at least 4.5:1 contrast in both modes, including at 72% opacity. The weather warning fade is the one exception.
- [ ] At 200% text, the mark scales with the name and nothing clips.
- [ ] A screen reader still hears the place name and the word.
- [ ] The small mark appears in all six places, and no old mark is left.
- [ ] On a 390px phone, no labels newly overlap on a busy map.
- [ ] Tests cover the rating-to-style mapping and the combined states.
- [ ] The user guide and landing page are updated.

Finish by giving Chris phone-sized screenshots of a quiet and a busy map in dark and light. His test: at arm's length, can he point to the Worth it places in two seconds on the quiet map, and to the Standouts on the busy one?
