### Refactor — the heat strip's derivations move into a hook and its remaining cells into parts

The heat strip's derived values (framing, the matrix, the lanes, watched dates, warnings, quiet days and each card's facts) now come from `hooks/useHeatStripModel.js` over pure rules in `utils/heatStripModel.js`, and its day header, rail, empty cell, quiet fold and cell, card body, footer, change line and beyond line are small components under `components/heatstrip/`. Nothing visible changes.
