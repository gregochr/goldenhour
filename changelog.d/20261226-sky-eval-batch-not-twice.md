### Fixed — the weekly sky-rating check is not paid for twice, and its results are not lost

While a sky-rating batch is still out, Run now is refused and the weekly run is skipped, with a sentence saying why.
The owner's manual Sky check is not affected. Saving the batch id is now one write, retried, so a passing database
fault no longer throws away paid results. Runs that could never finish, including those cut off by a restart, are
marked failed straight away. The results poll can no longer run twice at once and write duplicate rows.
