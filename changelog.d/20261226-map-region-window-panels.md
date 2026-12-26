### Refactor — map region and window panels split into pieces

`MapRegionPanel` and `MapWindowPanel` are cut into smaller components, with the pick medallion
shared between them, which clears their four size and complexity suppressions. Nothing a reader sees or hears changes.
