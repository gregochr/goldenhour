### Fixed — a failed frontend build names its cause again

When bundling failed, the service worker's precache step still ran and its "index.html not found"
error replaced the real one, so the log never named the broken import. The bundling error is now
printed. A build that succeeds without `index.html` still fails with the precache message.

One limit: an error thrown in a plugin's `generateBundle` or own `buildEnd` still shows the precache
message. The build still fails.
