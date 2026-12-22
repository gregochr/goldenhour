### Fixed — an intermittent failure in the app's settings-dialog focus tests

Two tests for the settings dialog's focus sometimes failed in CI. The cause was in the tests, not the app: an earlier
block in the same file faked `setTimeout`, and jsdom could lose the timer that runs animation frames when the real
timers came back, so no later dialog in that file took focus. The block now fakes only `Date`.
