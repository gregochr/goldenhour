### Fixed — a favourites test that could fail on a slow CI runner

The test probes for the favourites context copied its value in a passive effect, so a test waiting for the DOM to
say "ready" could read the copy before it was updated. They now copy in a layout effect. Test code only.
