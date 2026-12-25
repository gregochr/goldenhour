### Fixed — `NaN` is no longer accepted as a coordinate

A comparison such as `lat < -90 || lat > 90` is false for `NaN`, so an admin's hand-made request with
`"baseLat":"NaN"` saved `NaN` as a region's base. The same gap let `NaN` through a new location's
pin, grid cell and sky brightness, a moved location's pin, a simulated weather warning and an aurora
simulation; the location enrichment lookup and the drive-point search accepted non-finite
coordinates too. Each now answers 400. The enrichment lookup and the drive-point search also refuse
finite coordinates off the globe, as the valley-floor lookups already did. The app's own forms could
not send any of these.
