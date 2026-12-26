### Changed — the cloud approach reads take one query record

Backend refactor with no change in behaviour (backend debt plan, batch A12). Both
`OpenMeteoService.fetchCloudApproachData` methods now take the `ApproachQuery` record instead of eight
separate arguments, and `CloudPointCacheReader` reads the solar cone, the far point and the upwind sample
in named private methods.
