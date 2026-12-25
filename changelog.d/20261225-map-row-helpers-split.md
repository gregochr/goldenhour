### Changed — the map's row, label and panel helpers are split into smaller functions

Seven pure helpers (`mapTopics`, `mapDrilldown`, `mapLabels`, `mapVerdict`, `mapMotion`, `mapCallout`,
`skyCondition`) no longer exceed the size and complexity limits, so eleven suppressions are gone (debt plan batch
N3). Nothing is drawn differently and every export keeps its name and shape.
