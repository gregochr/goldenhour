### Refactor — MapPeekSheet.jsx's long component becomes named parts and steps

The phone peek sheet's prop defaults, row grouping, verdict-cell choice and label wording moved into a pure `mapPeekSheetModel.js`, and its three buttons and the Windows section's rows into `MapPeekSheetParts.jsx`; every hook, ref and effect stays in `MapPeekSheet.jsx`. Nothing visible changes, and the lint suppressions fall by 4 (356 to 352 on main as of this change).
