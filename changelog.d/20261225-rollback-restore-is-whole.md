### Fixed — the manual rollback can undo any release, and a cut restore changes nothing

`rollback.sh` now replaces the whole `public` schema and commits only if the whole dump was read, so a release
that added tables with foreign keys can be rolled back, its tables do not survive, and a killed or disconnected
restore leaves the database as it was. It writes its reports beside the dumps, generates an undo script, never
advises `docker compose start` once a run has reached the restore, and accepts a wrong manifest schema only with
`ACCEPT_SCHEMA`. A re-run of a successfully deployed release now keeps that release's rollback point, and a
corrupt dump is raised as a warning on the deploy run.
