### Chore — lint rejects browser globals that read like local names

`no-restricted-globals` now fails on a bare `origin`, `name`, `status`, `event` and the like, so a binding dropped from a destructure cannot silently resolve to a `window` property.
