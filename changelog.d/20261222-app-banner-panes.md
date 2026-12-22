### Refactor — App's banner block and pane elements move out of App.jsx

The banner block (the rewind pill, the aurora banner and the sighting slot, the backend-down notice) now lives in `components/app/AppBannerBlock.jsx`, and the map and Operations pane elements are built by `buildMapPane` and `buildOperationsPane` in `components/app/appPanes.jsx`, with no visible change. `App.jsx` sheds 49 counted lines (375 to 326); the suppression sum is unchanged (324 before and after on main as of this change).
