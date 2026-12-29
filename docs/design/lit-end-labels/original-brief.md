# Brief for Claude Design: telling ratings apart on the map's place labels

Attach with this brief: `current-map-four-states.png` (the real app today) and `marks-dark.png` (three rough ideas).

## The problem
On the PhotoCast map each place has a small label: a 9px mark, then its name. The mark is the only thing on the label
that says how good the sunrise or sunset should be:

| Word | Stars | Mark today |
|---|---|---|
| Standout | 5 | diamond |
| Worth it | 4 | filled circle |
| Maybe | 3 | half-filled circle |
| Poor | 1 or 2 | flat bar |

On a phone, **Maybe and Worth it look the same**: two small circles in close shades of orange. The owner uses this map
every day to answer one question: **"Where should I go?"** The answer should be readable at arm's length, without studying
symbols. This is the second design of these marks, so it needs to be judged on the busy cases, not on one tidy label.

## What the design must survive
The picture shows the same 390px phone map four ways: quiet and busy, in dark and light.

1. **Quiet:** one Worth it among many Maybes. It should jump out.
2. **Busy:** nearly everything is Worth it, with two Standouts. The map must stay calm, and the Standouts must still be findable.
3. **The glow:** the coloured field behind the labels uses the same colours as the ratings. It is brightest exactly where
   the best places are, so an amber label sits on amber.
4. **Light mode:** the scale runs from yellow to deep red-orange, so "best" is the darkest colour, not the brightest.

## Ideas so far (rough, not a direction to follow)
- **A. Fill the whole label when it is Worth it.** Strong on a quiet morning, and it matches the filled verdict pill on the place
  card. Likely to vanish into the glow, and to shout, on a busy one.
- **B. Bigger, more different shapes.** Clearer, but they must be learned, and a hollow ring already means "not rated yet".
- **C. Strength bars.** The order is obvious, but two and three bars look alike at this size.

Please explore beyond these.

## What a label can also carry
The rating must stay readable with any of these, and must not be mistaken for them:
- **Selected:** a 1.5px blue-grey ring (`#A8BCD8` dark, `#3F6592` light)
- **Tide suits the place:** a teal ring and a small teal wave after the name
- **Tide does not suit it:** the whole label at 72% opacity with a grey wave (Buttermere and Crummock Water in the picture)
- **In your plan:** a ✓. **Saved place:** a bookmark. **Hot topic:** a small badge before the name
- **Outside a selected weather warning:** the label fades
- **Not rated yet:** a small hollow ring. **Outside the reader's areas:** a small grey cross. **Stood down:** dotted border, hatched swatch

## Fixed
- The four words and what they mean. The label shows the place name; the word is spoken to screen readers.
- Never colour alone: the ratings must differ in shape, weight or fill too.
- Text contrast of at least 4.5:1 in both modes, and still readable at 200% text.
- No red for Poor. Warm colours mean good light only; a poor place is quiet, not alarming.
- ★ is taken: it marks the best place. ✓ is taken: it marks a planned place.
- Labels should not get noticeably wider. About 16 already compete for space on a phone, and wider ones push others off.
- No grouping of places into clusters. The glow itself is not changing.
- Aurora, astro and past sunrises and sunsets keep number stars and are out of scope.

## Where else the mark appears
The map's key, the rating filter buttons, the row of upcoming sunrises and sunsets on a place's card, the region panel, the
"best" place's word, and Ask PhotoCast's picks. The design needs a small standalone version for these, clearly from the same family.

## Values today
- Label: 10px semibold name, 2px by 5px padding, 12px radius, 5px gap. Page colour at 84% behind it (`#0E141B` dark, `#F2F5F8` light),
  1px edge (`#64768B` dark, `#6F8095` light). Name ink `#EDF2F7` in dark.
- Rating colours, from the same scale as the glow. Dark: 3 `#C4883A`, 3.9 `#FF9F40`, 4.3 `#FFB650`, 5 `#FFD27A`. Light: 3 `#EDB54E`,
  3.9 `#EC7322`, 4.3 `#DE561A`, 5 `#C43E10`.

## Please return
1. Two or three genuinely different directions, each drawn on **all four** maps in the picture at true phone size, with a recommendation.
2. For the recommended one: every state listed above, the four ratings side by side, the standalone version, and 200% text.
3. Exact values: sizes, colours, borders and spacing, in dark and light.

**The test:** at true size, at arm's length, can someone point to the Worth it places in two seconds on the quiet map, and to the two
Standouts on the busy one?

*About the picture: it is the real app with made-up ratings. Some positions are approximate, and the region names and tide marks on lakes
come from test data. Please ignore those.*
