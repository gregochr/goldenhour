### Fixed — the sunrise and sunset line stopped part way across the map

The dashed line drawn from a selected place towards the sunrise or sunset took its length from the
zoom level, so it ended in the middle of the map. It now runs off the edge at every zoom, and stays
there when you pan along it. It follows the great circle, so it still leaves the place on the right
bearing, and it no longer shows a clickable cursor.
