### Changed — the Map pane is in smaller pieces

The component that gathers the served forecasts for the map now reads them through five hooks (on screen or not, Ask,
the briefing's lookups, the past windows and ratings, and the heat field) and builds the heat field in a pure file,
`utils/paneHeat.js`. Nothing on screen changes: the map is handed the same values, with the same identities. A new
test pins every one of them. When the parent gives no
evaluation scores or seasonal features, the pane now passes neither and `MapView`'s own steady empty defaults apply, in
place of a new empty one on every render.
