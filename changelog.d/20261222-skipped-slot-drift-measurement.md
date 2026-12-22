### Added — the skipped-slot drift measurement script

A read-only export of the disposition table (`export_dispositions.sql`) and an offline script (`drift.py`) that
measure, from the owner's own exports, how often a rating left alone by a skip sits beside a fresh cone that has
risen 20 points or more, and whether the next run then downgrades it. The rules, gates and verdict order are the
pre-registered ones in `docs/engineering/skipped-slot-drift-plan.md`; it refuses to give a verdict before the tenth
day of captured data. Nothing in the app changes.
