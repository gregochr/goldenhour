### Fixed — a deploy that fails while starting the containers is now checked and, if broken, rolled back

If `docker compose up` failed during a release, the deploy script stopped there: no health check, no smoke check and no
automatic rollback, even though an old container might already have been removed. The script now carries on. It logs what
each container is doing, runs the usual checks and lets the usual rules decide. A failed start is never counted as a
pass. If nothing was replaced, the release that was already running is left alone,
its `nginx.conf` and `docker-compose.yml` are put back, and nothing is rolled back. A start that hangs is stopped after three minutes and treated the same way,
and a failed image download also puts the two files back. The log gives the next step to take.
