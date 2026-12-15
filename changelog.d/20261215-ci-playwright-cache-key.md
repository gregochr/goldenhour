### CI — The Playwright browser cache follows the installed version

The E2E and accessibility workflows now key the Playwright browser cache on the installed `playwright-core` version instead of a hardcoded number, so a Playwright bump that changes the browser build reinstalls it rather than restoring a stale cache and failing every test.
