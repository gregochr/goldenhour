### Changed — the tide almanac, tide facts and storm surge code is split into smaller methods

No behaviour change. `TideAlmanacSource`, `TideFactDeriver`, `StormSurgeFactsBuilder` and `SurgeCurveService`
now do their work in named private methods, clearing their seven code-metrics findings (budget sum 208 to 201).
New tests pin the almanac event's JSON, the tide height tests, the surge fact line and which coastal sites are
reported as missing surge parameters.
