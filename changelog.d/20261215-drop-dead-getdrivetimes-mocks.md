### Test — the frontend tests stop mocking the removed getDriveTimes

`settingsApi.js` no longer exports `getDriveTimes`, but about 65 test files still mocked, imported and awaited it.
Those mocks, imports, setup lines and the waits that existed only for its fetch are gone; four files whose import graph
never loads `settingsApi` also lose the now-empty `vi.mock`. Test counts and coverage are unchanged.
