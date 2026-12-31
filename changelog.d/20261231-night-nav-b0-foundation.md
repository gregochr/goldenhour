### Changed — the map's windows are now two sequences, Sun and Night

The map no longer mixes sunrise, sunset, astro and aurora in one list. A Sun | Night switch chooses between
them; Night is one row per night for tonight and the next three, read from `GET /api/nights`. The map opens in
Sun. Arrows and the window list stay inside the sequence on screen, an ended aurora alert falls back to dark sky
on the same night, and LITE readers keep the running night until dawn. This is the foundation slice of the night
navigation series (`docs/engineering/night-nav-plan.md`).
