### Fixed — a failed woodland rating is retried in the same cycle

A woodland request that came back unusable was dropped from the retry step, so that wood had no
fresh rating until the next cycle. It is now retried once, in the same retry batch as failed sky
requests and under the same cap of 5. Bluebell failures are still not retried.
