### Engineering — MapView: Leaflet leaf controllers and filter storage move to their own files

Eight Leaflet leaf controllers (`ZoomTracker`, `ZoomControlPositioner`, `BoundsTracker`, `SheetDismissOnMapTouch`, `TideUpsellDismissOnMapMove`, `MapBackgroundClickController`, `MapSizeSync`, `CentreOnHomeControl`) move from `MapView.jsx` to `components/map/controllers/`, the map filter storage helpers to `utils/mapFilterStorage.js` and `paneIsOffScreen` to `utils/paneIsOffScreen.js`, each with its own test file. A move only: no behaviour, prop, copy or CSS change (code-quality-plan.md Phase 2a).
