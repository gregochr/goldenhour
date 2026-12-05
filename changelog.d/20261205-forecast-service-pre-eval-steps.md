### Refactor — ForecastService's weather-and-triage body becomes named steps

The pre-evaluation body is split into named steps sharing one slot context, and the event and entity builders take that context instead of long argument lists. Same writes, events, logs and results in the same order; the metrics budget falls by 4.
