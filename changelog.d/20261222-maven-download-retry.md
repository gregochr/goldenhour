### Fixed — a release no longer fails on one throttled Maven download

The backend image is built from an empty Maven cache, and a 429 from Maven Central for a single POM
failed the v2.45.7 build: Maven's default retries give up after 30 seconds. Both Maven commands in the
image build now retry for about six minutes per file (or as long as the server's `Retry-After` asks, up
to ten minutes), and the image build job is capped at 45 minutes.
