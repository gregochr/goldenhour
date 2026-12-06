### Refactor — FurtherAhead.jsx's long component becomes named parts and steps

The Further ahead section's view-model steps move into the React-free `furtherAheadModel.js`, its derivations and focus moves into `useFurtherAheadView.js` and `useFurtherAheadFocus.js`, and its bar, chips, notes, month groups and unlisted rows into named parts in `FurtherAheadParts.jsx`. The rendered markup, keys, focus handling and callbacks are unchanged, and the four FurtherAhead.jsx size and complexity suppressions are removed, so the suppressions sum falls by four (376 to 372 on main as of this change).
