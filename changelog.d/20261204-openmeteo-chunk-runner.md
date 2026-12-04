### Refactor — Open-Meteo's briefing and air-quality batches share one retry loop

The two near-identical resilient chunk loops (briefing forecast and air quality) become one `OpenMeteoChunkRunner` driven by a per-batch spec (code-quality plan, Phase 4d PR B). Retries, pacing, cool-off stops, prefetch records and every log line are unchanged; six Checkstyle budget rows go.
