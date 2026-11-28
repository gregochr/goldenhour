### Added — low-cloud disagreement Phase 0 tooling

`scripts/model-disagreement/` gains `ml_models.json` (pinned component models, all values unverified until the owner
confirms them), `ml_common.py` (a Single Runs client with per-coordinate cache keys, the lead-fair run rule, the
`L` value and a raw export lookup) and `ml_probe.py` (`meta`, `retention`, `align` and `case` subcommands) with
offline tests and a README runbook. Measurement only: nothing in production changes and no Claude spend.
