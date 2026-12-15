### Refactor — LocationManagementView.jsx's long component becomes named parts and steps

The Locations view's long component is now a short one that calls named same-file hooks, with its pure decisions in `locationManagementModel.js` and the panel body in `locations/LocationPanelSlot.jsx`. Nothing visible changes. The frontend lint suppression ratchet falls by 3 (337 to 334 on main as of this change).
