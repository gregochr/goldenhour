### Added — Count Open-Meteo calls per UTC day

Every Open-Meteo forecast-family request is now weighted the way Open-Meteo weights it and counted against the
UTC day (`OpenMeteoUsage`), from the batch and briefing fetches, snow, wildlife comfort and astro conditions,
the elevation lookups, marine waves and the aurora weather enrichment. Each fetching job or cycle phase ends with one
INFO line, `Open-Meteo today (UTC): ~N of 10,000 weighted calls`, so the real daily figure is in the logs. The aurora
weather enrichment, which sent its own requests and ignored the client-wide cool-off, now sends nothing while
Open-Meteo is cooling off.
