### Fixed — the security scan builds its NVD database from data feeds and keeps the last good copy

The OWASP scan had no usable NVD database: API downloads were refused, the near-empty result was
cached, and the good copy was pruned, so every PR touching the pom or the workflow failed. The
scan now builds the database from NVD's public data feeds, with no API key. A PR with no usable
cached copy downloads the feeds itself, and `main` saves and prunes only after a completed
download. The cache has a new key prefix, so the part-finished database the old scan saved is
never reused.
