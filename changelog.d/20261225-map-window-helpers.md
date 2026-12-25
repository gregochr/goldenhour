### Refactor — the map's window helpers walk the briefing once

`windowsOf` now lives in `utils/windowKeys.js` (still exported from `locationSheet.js`) and serves the region gloss,
region best-rating and tide-window indexes, which each had their own copy of the walk. A few long conditions in the
stand-down, thin-sample, map-address and tide-fit helpers have names now. Clears eight old lint rows. No behaviour
change.
