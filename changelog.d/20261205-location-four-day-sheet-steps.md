### Refactor — LocationFourDaySheet.jsx's long component becomes named parts and steps

The location sheet's window row, its head, notes, hourly section and footer are now small named components (`LocationSheetRow.jsx`, `LocationSheetSections.jsx`), and its view-model steps (the opening row, the header meta, the wildlife-hide state, the per-row tide and warning facts) are pure functions in `locationFourDaySheetModel.js`. Nothing visible changes. The ESLint suppression sum drops (386 to 381 on main as of this change).
