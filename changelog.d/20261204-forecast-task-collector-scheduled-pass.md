### Engineering — Batch collector: the scheduled triage loop becomes a ScheduledPass

The scheduled batch collector's per-candidate triage loop now lives in a private inner `ScheduledPass` with named steps (lane, triage skip, admission, evening deferral, woodland, bluebell and sky placement). Every log line, disposition and counter is unchanged and in the same order; no behaviour change.
