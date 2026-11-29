### Changed — The briefing reuses the cycle's weather instead of fetching it again

Every forecast cycle fetched the full weather for each grid cell, and about ten minutes later its
briefing fetched the same forecast for the same cells again. Open-Meteo bills each coordinate, so that
second fetch spent up to about 1,500 of the 10,000 daily calls, and on 2026-11-28 production ran out
of them. The cycle now keeps each cell's forecast for 30 minutes and the briefing reuses it, fetching
only the cells the cycle did not. No rating input changes, with one declared exception: within a grid
cell the cycle fetched at its first candidate's coordinates and the briefing at its first location's,
so the briefing's temperature and apparent temperature can shift slightly, and its weather is some
10 to 15 minutes older. The briefing's API-call row now says what happened: it is logged only when
something was fetched, and a partial fetch is recorded as failed with how many cells were missing
(it used to read as a success).
