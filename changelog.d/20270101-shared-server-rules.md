### Changed — five hand-copied server rules now have one home each

No reader-visible change. Claude stop reasons are classified once (`ClaudeStopOutcome`), token
prices are read through one per-tier switch in `CostCalculator`, the near-term/far-term boundary is
one constant, "supermoon" is one test on `LunarPhaseService`, and the storm surge risk takes a
plain "big water" flag (by tide height) where it used to take a spring/king tide name. The unused
`isRareOpportunity` is gone.

### Fixed — a batch reply cut short by the context window was parsed as if complete

The forecast, aurora and Sky Eval batch paths now reject a `model_context_window_exceeded` stop as
they reject `max_tokens`, as the synchronous path already did. The reply is never parsed (so a
partial one cannot be salvaged into a stored forecast), its billed usage is kept on the failed row,
and the retry phase picks a forecast request up again.
