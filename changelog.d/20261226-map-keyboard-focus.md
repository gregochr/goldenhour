### Fixed — keyboard focus no longer drops to the page on the map

A keyboard or screen-reader user keeps their place when the thing holding focus goes away:

- the Regions list reopened with the Lite "Your places" note still open, then a region pressed: focus returns to **Regions**;
- Escape inside the map's legend: focus returns to the legend bar;
- Ask switched off, or the reader's role changing, while the phone's Ask box holds focus: focus moves to a button beside it;
- clearing Find's area row: focus moves to **Find**;
- a focused place label or topic badge hidden for lack of room: focus moves to another label of that place, or to the map;
- the window narrowing past 1024px with focus on the Ask field: the field keeps it;
- the window widening past a phone (turning it sideways, say) with focus in the bottom sheet: focus moves to the matching
  control, **Tide**, the window button, **Filters** or the Ask field.

The map itself now has a name ("Map") and shows a focus ring inside its edge when you reach it with the keyboard.
