### Changed — each map panel now says for itself that place labels must keep clear of it

No reader-visible change. The label placer used to keep a list of the selectors of every panel drawn over the map, so a
new panel meant editing a list elsewhere and renaming a class could silently stop labels avoiding it. Each surface now
carries a `data-map-obstacle` attribute. The docked place panel's pan reads the scored toast's 54px offset from the
stylesheet instead of keeping its own copy.
