### Internal — the map's close actions and Escape rules have their own files

The code that closes the warning, Best bet and drilldown layers, and the order in which Escape closes them, moved out
of `MapView.jsx` into two small files. Nothing a reader sees or does has changed.
