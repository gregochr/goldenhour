### Fixed — aurora window on the light theme showed map tiles from the wrong place

Stepping into an aurora window on the light theme switches the map to its dark night look, and on a phone that could
leave the map drawing tiles from another part of the world (Turkey or Serbia) under the correctly placed UK markers
and overlay. The basemap layers are now rebuilt when the theme switches, so the tiles stay under the right place.
