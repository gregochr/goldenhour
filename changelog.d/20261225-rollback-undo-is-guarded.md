### Fixed — undoing a rollback no longer destroys data without asking

The undo now runs the same code as the rollback: it says what will be lost, needs the version typed, checks its
dump first, takes a fresh safety dump and restores in one transaction, putting back any image pin that was there
before. It is refused once production is no longer pinned by that rollback, and a record of an unfinished run is ignored once the
application has been started since. The application is now stopped before
the safety dump, so nothing written is left out of it, and is started again if a run ends before the restore. A
dump without pg_dump's completion line is refused by the rollback, the undo and the pre-release backup, even
inside a valid gzip. A dump or restore gives up after 60 s on a held lock, two runs cannot overlap, and a dropped
SSH session no longer stops a run half way. A release that deployed successfully and was then rolled back by hand
takes a fresh backup when it is deployed again.
