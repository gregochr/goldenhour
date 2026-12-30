### Fixed — missing weather no longer counts as a clear or foggy night for stargazing

When a forecast had no cloud reading for part of a night, stargazing treated that time as clear
sky, and a missing visibility reading counted as fog. Those hours are now left out. If too much
of a night is missing, the place is not rescored and keeps its earlier score where it has one,
although Ask leaves it out of its night answer until it is scored again.
