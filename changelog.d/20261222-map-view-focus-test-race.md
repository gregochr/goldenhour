### Fixed — two intermittent focus tests in the map view's shell suite

`WindowFirstShellMapView.test.jsx` now waits for the location sheet to take focus before pressing Back. It could
press Back before the animation frames that move focus had run, which failed that test and leaked a frame that
failed the next one. No product code changed.
