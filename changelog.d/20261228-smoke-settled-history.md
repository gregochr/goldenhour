### Fixed — a browser test of a saved plan no longer fails when the machine is busy

Closing a dialog steps the browser's history back a moment after the dialog has gone. A test that reloaded at once
could have its reload cancelled by that step. The browser tests now wait for the history to settle before they move
on. The app is unchanged.
