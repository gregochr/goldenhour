### Fixed — a corrupt pre-release dump no longer counts as a rollback point

Retention counted a point as usable if its dump existed, so a corrupt dump took one of the kept places and pushed
a good one out. Each older dump is now tested with `gzip -t`. One that fails is warned about and is neither
counted nor deleted.
