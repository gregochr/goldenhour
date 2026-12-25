### Changed — the batch result processor is split into three classes

`BatchResultProcessor` was one long file. The forecast batch loop is now `ForecastBatchPass`, and
reading a result's id, choosing its lane and finding its location is now `BatchResultRouter`. The
code was moved, not changed: the same results are written, the same failures are recorded and the
log lines come from the same logger. A new test pins that two bluebell results for one region are
both kept.
