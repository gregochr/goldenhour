### Changed — the map view's styles load with the map, not before the first paint

The rules only the map view can use moved out of the render-blocking stylesheet into `src/map.css`,
which loads with the map's own chunk. The first-load stylesheet drops from about 61 KB to 46 KB
gzipped. Nothing looks different. A test fails if a class from that sheet is used outside the map,
and `check:entry` fails if the sheet creeps back into the first load or is left out of the precache.
