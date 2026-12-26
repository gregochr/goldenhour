### Changed — the map's heat layer and heat canvas hook are split into smaller pieces

No behaviour change. `MapHeatLayer`'s painting helpers are now in `utils/heatLayerPaint.js`, its map-event rules in
`hooks/useHeatGesture.js` and its land-geometry fetch in `hooks/useLandUpgrade.js`; `useHeatCanvas` is split into
private hooks in its own file. New tests pin the exact options given to the field painter, the number of repaints per
event and the order of the canvas calls.
