### Engineering — The admin region-filtered batch collection broken into named steps

`ForecastTaskCollector.collectRegionFilteredBatches` is now a short orchestrator over named steps: region-filtered candidate collection, the weather and cloud pre-fetch, and one per-candidate admission step over a small `RegionPass` record. Every log line, the order of the service calls and the canopy-candidate exclusion are unchanged, so there is no behaviour change; the code-metrics budget drops from 448 to 445.
