### Changed — the server scripts are tidied, and the nightly backup is now tested

The nightly database backup, the daily health check and the web server log test are written in the safer style
SonarCloud asks for. The backup script and the health check's "updates waiting" count now have tests; before this
the backup had none. The one-off script that moved the database folder is deleted, because that move is finished.
The backup on the server only changes when the copy of the script there is updated.
