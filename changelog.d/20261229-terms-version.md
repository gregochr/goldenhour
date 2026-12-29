### Fixed — new accounts record the terms version the page shows

A new account was recorded as accepting the "April 2026" Terms while the Terms page said "Last updated:
November 2026". The app now records "November 2026", and a backend test fails if the two differ again; CI
no longer skips the suites for a change to `landing/terms.html` alone. Existing accounts keep the version
they were recorded with.
