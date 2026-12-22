### Fixed — order-dependent unit tests

Test-only; no app behaviour changes.

- Unit tests that failed under `--sequence.shuffle` no longer depend on an earlier or later test: lazy chunks and
  module latches (Ask sheet, settings dialog, Find, aurora thumbnail, location sheet, land geometry), a mock return
  value and a `hidden` attribute that outlived their tests, a calendar assertion that did not wait for its data, and
  a jsdom animation frame counted as a screen timer.
