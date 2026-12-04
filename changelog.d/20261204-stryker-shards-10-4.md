### Testing — Stryker shards 10 and 4 back over their floors

Direct tests for `windowFirstRows`, `weekBest`, `windowFirstStrip`, `windowFirstTopics`, `locationAdmin`, `locationEdit`, `locationSheet`, `jobRunPanel` and `leaveBy` kill 39 mutation survivors that the weekly Stryker run reported (shard 10 at 95.65 against a floor of 96, shard 4 at 96.51 against 97); `windowFirstRows.js` had no test at all. No source changed; the plan gains its Phase 5 section (the survivor-killing rules and order).
