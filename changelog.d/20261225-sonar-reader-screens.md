### Changed — reader screens, hooks and helpers: 51 SonarCloud findings

Batches F2 and F3 of the SonarCloud backlog plan. Promises that are meant to run alone now say so with
`void`; the sorts name their order with a shared `compareText` (the same order as before, not a locale
sort); `parseFloat`, `parseInt`, `isNaN` and `NaN` are read off `Number`; and two slow text patterns
(region names, the map's day labels) were rewritten to run in linear time, pinned by lists of what they
do and do not accept. No behaviour changes.
