### Internal — the dialog-layer limit is four

`MAX_LAYER_DEPTH` in `utils/dialogHistory.js` goes from 3 to 4 (the map view plus three). One path on a phone needs it:
map view, Settings, the sub-regions picker sheet, its confirmation. It only drives the development warning, so nothing
a reader sees changes, and every refusal (Find, the map list, the guide) is as before. New screens should still aim for
two dialogs. A smoke test now walks that path closed by Back, by Escape and by a mix.
