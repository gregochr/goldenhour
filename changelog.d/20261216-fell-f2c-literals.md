### Changed — Colour literals become tokens, and a guard keeps them there
Every raw colour in the app's code (hex values, `rgb()` tints, shadows, and Tailwind's default-palette classes such as `text-gray-900`) now reads from a named token, a mix of tokens, or one palette module (`utils/palette.js`) for the map and canvas layers. Looks are unchanged apart from a few small hue shifts where a default-palette class moved onto the nearest role colour. Pressed filter and topic chips on the map and the Sky Eval segments and chips now use the solid pressed fill, as the other segmented controls do. Two new rules in the controls guard, `colour-literal` and `tw-palette-colour`, fail the build on a new raw colour; the Met Office warning colours, the heat-field alpha mask and the score-ramp stops are the counted exceptions.

What changes on screen, beyond that:

- The map's tide strip fill and its dashed line now take the Fell tide blue and ink, not the old warm teal; the Tide button's border on the map and the "In next 4 days" pill in Further ahead take the same blue.
- The sighting banner's fallback accent is the Fell violet, not the old warm one.
- On the run progress rows, Pending and Skipped are both the plain chip fill now (they were two greys), and Failed is a red wash with red text rather than a solid red pill, so its label reads.
- Errors and destructive actions (error boxes, the Delete button, the urgent session-expiry bar, the Failed state) use the error red, and warnings (the uncovered-areas note, the aurora notices, the sub-region policy warning, the session-expiry warning, the Pro badge, the Evaluating state) use a new caution amber, so the two are never the same colour.
- Pressed chips on the map (the seen chip, the topic chips, the dark filter chip) and the Sky Eval chips and segments now take the solid pressed fill with dark text and a dark focus ring, as the other segmented controls do.
- The Save button on the scheduler's edit row underlines on hover (its hover colour was the same as its resting colour).
