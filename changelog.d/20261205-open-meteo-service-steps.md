### Refactor — OpenMeteoService's long fetch methods become named steps

OpenMeteoService's directional-cloud and cloud-approach fetches move to `DirectionalCloudFetcher` (split into cone, antisolar and far-solar steps, with an `ApproachQuery` record in place of the nine loose values), its batch pre-fetches to `OpenMeteoPrefetcher`, and the two single-location fetches share one job-run logging step. Behaviour is unchanged (the same requests, job-run rows, log lines and exceptions in the same order, pinned by `OpenMeteoServiceStepOrderTest`), and the code-metrics budget falls by 7.
