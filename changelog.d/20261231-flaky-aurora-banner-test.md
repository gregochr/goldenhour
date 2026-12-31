### Tests — the aurora banner press test no longer depends on render timing

The test for pressing the banner after its night has ended moved the clock first and pressed afterwards. Under load, a
late render from the page loading could land in between, take away the banner's door, and fail the test. The clock now
moves in the same synchronous block as the press.
