### Fixed — a browser test of how a forecast has moved passes on any date

On a desktop the map opens a window's best place by itself, and that place reads its own history. The test counted
every read, so it failed on dates when the best place was not the one it went on to pick. It now counts only the
picked place's reads, still exactly one. The app is unchanged.
