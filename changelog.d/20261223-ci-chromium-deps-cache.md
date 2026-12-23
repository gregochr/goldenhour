### Fixed — a slow Ubuntu mirror can no longer use up the browser tests' time in CI

Chromium's system packages are now cached between runs. When they have to be downloaded, each mirror gets a time limit
and another one is tried after it.
