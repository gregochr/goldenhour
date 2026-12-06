### Refactor — BluebellHotTopicStrategy's long method becomes named steps

The bluebell hot-topic detector's three-argument `detect` is now a short loop over named private steps (the fresh-signal filter, the per-date grouping, the per-day topic and the region cut). The code-metrics budget falls by 3 (266 to 263 on main as of this change); behaviour is unchanged.
