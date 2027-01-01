### Changed — adding a field to a served record no longer means rewriting its copies

No reader-visible, wire or stored-value change. The `with...` copy methods on `BriefingRegion`,
`BriefingSlot`, `BriefingWindow` (and its `Pick`) and `HotTopic` listed every component by position,
so a missed or swapped one silently nulled a field. They now use Lombok's `toBuilder()`, and
`LocationDtoMapper` names each `LocationDto` field. The Lite and gated projections (`forLite`,
`forGated`) stay positional on purpose, so that a new field cannot reach a Lite reader without
someone deciding that it should. `RecordWitherPreservationTest` now covers `HotTopic` too.
