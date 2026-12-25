### Changed — sub-region settings logic moved into hooks

First of two parts splitting the Settings "Your sub-regions" section: the read, draft and picker state is now
`useSubRegionState`, saving is `useSubRegionSave`, and what the section shows is worked out by the pure
`utils/subRegionFacts.js`. No change to what the screen does.
