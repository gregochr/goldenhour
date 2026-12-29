### Changed — The briefing reuses the cycle's horizon cloud instead of fetching it again

A forecast cycle samples cloud at the same distance and bearings as the briefing's horizon points, minutes before the
briefing that follows it. Those cloud cells are now kept in memory for 30 minutes, and the briefing fetches only the
points they do not cover. A briefing with nothing to fetch makes no Open-Meteo request for horizon cloud and logs no
API call. A horizon fetch that comes back short is now logged as not succeeded, with the number of cells missing. The
saving has not been measured.

**Input change:** a reused horizon reading comes from the cycle's finer 0.1° cell rather than the briefing's 0.25°
cell, so a briefing verdict can move slightly.

The horizon readings are now matched to the location's forecast by hour rather than by position. Before, a forecast
reused from before midnight UTC beside a horizon fetch made after it read the horizon cloud 24 hours out, which in
summer the overnight cycle's timing could cause.
