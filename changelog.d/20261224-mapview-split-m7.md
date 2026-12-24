### Changed — Map: the hot-topic data and the older-day names are their own modules

Step M7 of the MapView split (`docs/engineering/mapview-split-plan.md`), with no change to what a reader sees. The
chips' and four-day grid's data is `hooks/useMapTopicData.js`; the older stored day's names are
`utils/mapOlderDayLabels.js`.
