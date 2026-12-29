### Changed — Stargazing scores now come from the afternoon refresh's weather

Astro conditions are now scored at the end of the afternoon forecast cycle, from the weather it has just
fetched, before Ask PhotoCast writes its ready answers. A normal day makes no extra Open-Meteo forecast
request for them (up to about 640 weighted calls saved) and pays for the night-sky answer once. Places in one
grid cell now share one forecast for these scores.

**When they refresh:** the scores used to refresh at 15:30 UTC. They now refresh when the afternoon cycle
does, which in midsummer is the early evening rather than 16:30 UK. The stargazing job stays as a fallback,
moved to 60 minutes before sunset (V251, only if it still held the seeded 15:30), and runs only when the
cycle has not scored every place. "Run now" still fetches fresh and always runs.
The Scheduler panel now offers "Switch back to a fixed time" for this job, and no longer shows it the
forecast cycles' preview or restart notes.
