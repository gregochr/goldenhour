### Refactor — App.jsx's map handoff payloads become pure helpers

The two payload shapes that `openMapTabFromPlan` hands the Map pane moved into `utils/mapHandoff.js` (`inPlaceMapHandoff`, `planMapHandoff` and `optionalHandoffFields`), with no visible change. App.jsx's `complexity` suppression falls from 2 to 1 and the frontend sum from 338 to 337 (on main as of this change).
