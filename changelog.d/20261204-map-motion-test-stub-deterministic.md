### Engineering — Tests: the map-motion transition stub no longer races React's act

The `WindowFirstShellMapMotion` test's `startViewTransition` stub deferred its update callback with a 0 ms timer, which React's async `act` could let fire before the click returned, so the weekly Stryker dry run failed in every shard. The stub now holds the callback until the test lets a frame pass, so the "pending" assertions are deterministic.
