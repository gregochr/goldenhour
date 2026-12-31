### Docs — the aurora refresh before dark is planned, and on hold

Phase 2 of `docs/engineering/aurora-dark-hours-cloud-plan.md` is rewritten after a review against the code. It now re-reads
the cloud for free before dark and pays for a new scoring only if enough places changed, at most once per alert night. The
earlier outline's rule of scoring at the eased level is dropped. The build waits for measured costs and one real alert.
