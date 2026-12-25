### Changed — SonarCloud housekeeping: mock-ups, the pipeline page, an unused Dockerfile, research scripts

SonarCloud no longer analyses the design mock-ups under `docs/design/` and `docs/engineering/design/`. That hides
every finding in them, and anything put there later.

The headings in `docs/pipeline-reference.html` are now buttons, so its sections open from the keyboard. It looks
the same.

The root `Dockerfile` is deleted: nothing built or ran it (the release builds `backend/Dockerfile` and
`frontend/Dockerfile`). The landing image now fingerprints its assets with SHA-256, so every asset URL changes
once at the next landing release. A CSS declaration that had no effect is gone from the home page.

Small fixes in the research scripts, with the same results from the same inputs. The map-frame measurement
(`scripts/measurements/p4a-map-frames/measure.mjs`) now needs `ADMIN_PASSWORD` set.
