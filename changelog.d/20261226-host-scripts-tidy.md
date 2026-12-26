### Fixed — the nightly backup cannot keep a half-finished file

The backup now refuses a dump that did not reach its end, and leaves the last-success time and the older backups
alone when it does. A dump already on disk is only kept if it is complete. A weekly copy that fails part way is
removed and the run is reported as failed, but the off-box copy and the tidying of old backups still happen; a
missing weekly is made later in the same week from Sunday's dump. Only one backup runs at a time, half-written
files from a stopped run are cleared away, and today's backup is never tidied away. Old backups are only deleted
if the script's own naming put a date on them. The health check no
longer reports a broken release because its timeout setting is written like `08`.

The server scripts are also written in the safer style SonarCloud asks for, and the one-off script that moved the
database folder is deleted.

**A deploy does not update the backup script on the server.** It has to be copied there by hand: compare first, copy,
run it once, and look for today's file and the success time. The steps are in `README.md`.
