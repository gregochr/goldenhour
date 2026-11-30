### Fixed — flaky Find ⌘K / Escape tests

`WindowFirstShellFind` ("opens Find with ⌘K and with Ctrl K") and `AskShellKey` pressed Escape the instant Find's panel appeared, before React had run the passive effect that attaches `Modal`'s Escape listener, so a slow CI runner dropped the key and the panel never closed. The shared `expectActs()` helper (and the one Escape-after-open test in `AskShellKey`) now flush effects first. Test-only; no product change.
