### Fixed — intermittent failures in the focus tests, and one test that could not fail

All of these were faults in the tests, not the app.

Two tests for the settings dialog's focus sometimes failed in CI. An earlier block in the same file faked
`setTimeout`, and jsdom could lose the timer that runs animation frames when the real timers came back, so no later
dialog in that file took focus. The block now fakes only `Date`.

Two map view tests sometimes failed. One pressed Back before the location sheet had taken focus, and the frame it left
pending then fired inside the next test. It now waits for the sheet to hold focus.

The test that Ask stays shut over a dialog the Plan screen does not own passed even with that refusal deleted, because
the lazy sheet could never have appeared by the time it looked. It and its neighbours now load the sheet first.

The heat canvas tests had the same latent fault as the settings dialog's: a block that fakes `setTimeout` could leave
`requestAnimationFrame` dead for the tests after it. It now runs any pending frame before restoring the real timers.
