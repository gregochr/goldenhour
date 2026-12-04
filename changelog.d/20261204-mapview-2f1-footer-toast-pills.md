### Engineering — MapView: counts footer, scored toast and empty pills become child components
The counts footer, the scored-locations toast (with its phone-only 3 s fade state) and the two empty-state pills moved out of `MapView.jsx` into `MapCountsFooter`, `MapScoredToast` and `MapEmptyPills` under `components/map/`. Markup, classes and test ids are unchanged; there is no behaviour change.
