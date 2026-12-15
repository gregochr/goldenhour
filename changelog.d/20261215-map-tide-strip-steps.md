### Refactor — MapTideStrip.jsx's long component becomes named parts and steps

- The map view's tide strip is now a short component over its decisions and drawing: the pure steps (prop defaults, the footer copy, the curve paths and overlay positions) live in `mapTideStripModel.js`, the stateless chart pieces and the teaser and collapsed rows in `MapTideStripParts.jsx`, and its three effects became named hooks in the same file. Nothing changes on screen, and the lint suppressions fall by 4 (348 to 344 on main as of this change).
