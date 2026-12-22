### Added — test Haiku 5.5 with thinking in the Sky Eval

A new model, "Haiku 5.5 (thinking)", can be run from Operations → Sky Eval: Haiku 5.5 at medium effort
with its adaptive thinking left on. It is for the eval only. No run type offers or accepts it, nothing
selects it by default, and the weekly eval starts with it unticked (V237). Haiku 5.5 itself still runs
with thinking off.

### Fixed — the Sonnet 5.5 cache-read price was double

Cache reads on Sonnet 5.5 are now priced at $0.10 per million tokens, not $0.20. Costs already recorded
are not rewritten, so earlier Sonnet 5.5 figures overstate the cache-read share by 2x. An
`application.yml` that sets `cost.sonnet55-cache-read-usd-per-mtok` overrides the new default and needs
the same change.
