### Fixed — adding a place checks its height and trims its name

Adding a place now refuses a height outside -50 to 1,500 metres, as editing one already did. The name is trimmed
before it is checked and stored, so " A " clashes with "A". An edit that leaves a stored height alone is no longer
refused when that height is outside the range. An unreliable test of the gloss executor was also fixed.
