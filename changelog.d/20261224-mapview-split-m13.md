### Refactor — MapView split, step M13

The Map's drive and reach accessors moved into `useMapReach`, the facts about home and the reach map into a helper, and
the Filters count with "Clear all" into another. Three filter toggles that only passed a call on are gone. Nothing a
reader can see or do changes.
