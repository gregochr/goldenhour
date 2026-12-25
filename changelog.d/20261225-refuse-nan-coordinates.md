### Fixed — `NaN` is no longer accepted as a coordinate

A comparison such as `lat < -90 || lat > 90` is false for `NaN`, so an admin's hand-made request with
`"baseLat":"NaN"` saved `NaN` as a region's base. The same gap let `NaN` through a new location's
pin, grid cell and sky brightness, a moved location's pin, a simulated weather warning and an aurora
simulation; the location enrichment lookup and the drive-point search accepted non-finite
coordinates too. Each now answers 400. The enrichment lookup and the drive-point search also refuse
finite coordinates off the globe, as the valley-floor lookups already did. The app's own forms could
not send any of these.

A new location's grid cell must now be on the globe, and a pin that is not is no longer sent to the
road-routing service before being refused. Changing a job's schedule now answers 400, instead of
failing or silently storing something else, when the delay is not a whole number of milliseconds or
is over 7 days, or the cron expression is not text. A longer delay that is already stored still runs.
