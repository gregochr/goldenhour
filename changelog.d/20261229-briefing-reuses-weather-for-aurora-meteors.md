### Changed — the briefing no longer refetches weather for aurora and meteor places

Aurora (tonight and tomorrow) and the meteor shower clear-sky count now read the forecasts the briefing
build already holds. Only grid cells it lacks are requested from Open-Meteo, once per cell. Places that
share a grid cell now share one reading, and it can be up to 30 minutes older than a fresh request.
