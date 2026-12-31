### Added — seasons as a list, with bluebells as its first row

A season is now a row, not code: a name, an icon, usual dates and this year's "out" and "over" reports, linked to the
places that have it. `GET /api/seasons` serves the seasons for readers, `/api/admin/seasons` edits them, and a location
carries its seasons (each with an optional note) and a "known for" line. Bluebells (18 April to 18 May) is seeded and
linked to every bluebell place (V255). Nothing about the existing bluebell behaviour changes yet, and nothing on screen
reads the new data yet.
