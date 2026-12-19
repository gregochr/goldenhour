### Fixed — 4★ and 5★ heat colours read warm in the light theme

In the light theme the map's heat field was drawn at an alpha of 120 and then faded to 35% at street zoom, so a lone 4★ pin painted a pale peach barely off the ground, level with a 3★ pin, and 5★ did not stand out. The light field now paints at full alpha and settles to 80% at street zoom (a new `heatFloor` on the palette), and the This week thumbnails take the theme's field alpha too. Dark is unchanged.
