### Changed — Map: the aurora and night answers are their own hooks

Step M8 of the MapView split (`docs/engineering/mapview-split-plan.md`), with no change to what a reader sees. The
alert state, the viewline, the night answers, the preview nights and the live night's row are in
`hooks/useMapNight.js`.
