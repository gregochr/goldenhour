### Changed — five hand-copied server rules now have one home each

No reader-visible change. Claude stop reasons are classified once (`ClaudeStopOutcome`), token
prices are read through one per-tier switch in `CostCalculator`, the near-term/far-term boundary is
one constant, "supermoon" is one test on `LunarPhaseService`, and the storm surge risk takes a
plain "big water" flag (by tide height) where it used to take a spring/king tide name. The unused
`isRareOpportunity` is gone.
