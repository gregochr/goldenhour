### Refactor — WindowGlanceLanes.jsx's long component becomes named parts and steps

The glance lanes' day selection, row layout, edge and spoken-name logic moved into `windowGlanceLanesModel.js`, and each lane kind (topic, warning, watched, source line) became its own component in `WindowGlanceLanesParts.jsx`. Nothing visible changes, and the ESLint suppression baseline falls by four (364 to 360 on main as of this change).
