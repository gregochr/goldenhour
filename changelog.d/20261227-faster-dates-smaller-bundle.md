### Changed — dates are formatted once per format, and propTypes no longer ship

The dates a reader sees are now formatted through one shared, cached formatter per format instead of building a new one
on every call (about 50 µs against under 1 µs), and the production build drops the `propTypes` declarations React 19
ignores: about 10 KB gzip less on first load, 11 KB on the map and 13 KB on Operations.
