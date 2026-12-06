### Refactor — MapWarningChips.jsx's long component becomes named parts and steps

The Map warning rows' counts, labels, ids and class lists moved into a React-free `mapWarningChipsModel.js`, and the long `WhereRow` and `MapWarningChips` components split into small named parts (the Show on map toggle, one warning row, the strip). No visible change, and the ESLint suppression baseline falls by four (372 to 368 on main as of this change).
