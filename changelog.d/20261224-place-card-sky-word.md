### Changed — the map place card no longer names the cloud overhead, and its tide line has no height

The conditions box no longer heads itself with the cloud ("Overcast overhead" under a 4★ read as a contradiction):
rain, showers, drizzle, sleet, snow, thunder, fog and mist are still named with their symbol, and the temperature,
wind and rain line and the badges are unchanged. The tide line drops its height (`wants low water · mid tide, rising at
05:42`), which was measured from mean sea level and so often negative; Ask PhotoCast's one sentence explaining the old
"x m of y m" form is gone with it. `GET /api/briefing` no longer sends the slot's cloud, visibility, humidity and
weather-code figures or `tideHeight`; the stored briefing is unchanged. Briefings stored before this keep the old tide
sentence until the next build.
