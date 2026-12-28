### Fixed — a smoke test that could fail on timing

The browser test for the plan page on a folding phone now waits for the closed map to finish with the browser history before it reloads the page. A release deploy failed once on that race.
