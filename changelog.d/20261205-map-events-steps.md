### Refactor — mapEvents.js's long functions become named steps

The map's event-list builder (`buildMapEvents`), the past-window builder, the solar-row predicate and the clock-boundary scan are now short functions calling named steps; the pure lookups moved to `utils/mapEventSteps.js`, and two row builders take an options object instead of six or seven positional arguments. Nothing visible changes.
