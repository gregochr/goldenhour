### Changed — Coming up: the code that joins a tide run and a supermoon has its own class

No behaviour change. The part of the Coming up feed that merges a tide run and a supermoon into one
card moved out of `ComingUpAssembler` into `CoincidenceMerger`, with the working entry (`StagedEntry`)
beside it. First of three splits of that class. A new test records the whole feed as JSON, so the
later two splits have something to be checked against.
