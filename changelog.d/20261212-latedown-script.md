### Tooling — Late low-cloud downgrade measurement script

- `scripts/far-cloud-p1/latedown.py` measures, from the forecast export, whether a morning run that cut a rating after reading more horizon low cloud is more often right or wrong against ERA5, with a control for ERA5's general under-reading and the verdict rules fixed in `docs/engineering/late-downgrade-plan.md`. It also corrects a stale note in `lowdeck.py` (the low-cloud triage line has been 60%, not 80%, since 2026-11-16). Measurement only; nothing changes in production.
