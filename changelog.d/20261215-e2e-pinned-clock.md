### Test — The E2E smoke suite runs on a pinned clock

The smoke suite's backend and browsers now start from one midday instant (12:00 UTC on the UK date the run began) and tick on from it, so a run that starts just before UK midnight can no longer see the seeded fixture and the browser disagree about today. The pin lives in local-only test code; production behaviour is unchanged.
