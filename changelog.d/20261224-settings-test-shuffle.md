### Fixed — Settings tests no longer fail on some shuffled orders

The "last calculated" test faked `setTimeout`, which jsdom uses to drive animation frames; a frame asked for under
the fake was discarded, and every later test in the file that waited for a dialog to take focus then failed. It now
fakes only the clock and the interval. Test-only.
