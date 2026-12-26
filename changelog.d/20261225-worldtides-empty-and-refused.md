### Fixed — a bad answer from WorldTides can no longer wipe or waste your tides

- **An empty answer no longer deletes a place's tides.** If WorldTides replied "success" with no high
  or low water, the app removed the coming weeks of tides and stored nothing. It now keeps what it
  has, records the fetch as failed and tries again next time.
- **A refusal stops the run.** A bad key, used-up credits or "too many requests" now stops the
  12-month backfill at once, and the weekly refresh after two refusals in a row, instead of going on
  to ask for every remaining week and place. The job run and the scheduler screen say how many places were not fetched.
- **A stopped run no longer leaves the same places behind every week.** The weekly refresh now asks first for the places whose
  stored tides end soonest, and a place whose fetch failed is counted as failed on the job run.
- **One bad place does not hold up the others.** If WorldTides rejects one place's request, its
  backfill stops and the rest carry on. Three failed requests in a row also stop that place.
- **A backfill that stopped is finished properly next time**, with no days missed between the two runs.
- **A problem saving the call's cost record no longer throws away tides you have already paid for.**
