### Chore — CI runs the frontend tests in two shards

The Vitest suite now runs as two parallel shards, with lint, audit and build beside them. The required check
"Frontend — Lint, Test & Build" merges the two reports and applies the same coverage floors to the whole suite.
