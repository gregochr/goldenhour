### Fixed — undoing a rollback no longer destroys data without asking

The undo now runs the same code as the rollback: it says what will be lost, needs the version typed, checks its
dump first, takes a fresh safety dump and restores in one transaction, putting back any image pin that was there
before. A dump without pg_dump's completion line is now refused by the rollback, the undo and the pre-release
backup, even inside a valid gzip. A restore gives up after 60 s on a held lock, two runs cannot overlap, a dropped
SSH session no longer stops a run half way, and a release redeployed after a hand rollback takes a fresh backup.
