### Changed — Coming up: the code that builds a tide run's entry has its own class

No behaviour change. The tide half of `ComingUpAssembler` (a spring or king run's score, figures, day
ranges, fact rows, "biggest until" and threshold lines) moved into `TideEntryEnricher`, and what the
assembler, the merger and the tide code all read from an event moved into `EventFacts`. Second of
three splits of that class. New tests pin the warning lines and the edges of the tide wording.
