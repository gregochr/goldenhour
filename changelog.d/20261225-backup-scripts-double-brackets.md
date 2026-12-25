### Changed — the release backup and rollback scripts use `[[`

`pre-release-backup.sh`, `rollback.sh` and `record-deployed-images.sh` now test with `[[` rather than `[`.
`PRE_RELEASE_KEEP` is now read explicitly as a decimal number, because inside `[[` a leading zero would mean
octal and a plain conversion would have deleted every older rollback point for `08`. New shell tests pin the
retention count, `record-deployed-images.sh` and a whole manual rollback against a stub Docker.
