### Engineering — Tests: the E2E smoke waits for the map view's address instead of reading it once
The "a window that has passed" smoke test read `location.hash` once, but the map view's address is written only after the map's own window has resolved, so it could see the bare `#map` and fail intermittently. It now polls until the full `#map/<date>/<event>` address appears.
