### Changed — the Ask snapshot builder is split in three

`AskSnapshotBuilder` was 503 lines of code. The night forecasts now live in `AskNightsBuilder` and the later (tide-only)
windows in `LaterWindows`, both package-private helpers built inside the builder's constructor. Nothing about the
snapshot changes: new golden JSON tests, written on the old code, pass unchanged. The size budget falls from 112 to 111.
