# Early-look check

Measurement tool for `docs/engineering/early-look-check-plan.md` (sections 2 to 5). Python 3.9, standard library.

    cd scripts/measurements/early-look
    python3 -m unittest discover -s tests                     # no network
    python3 fetch.py --dry-run             # calls and weighted cost, no network
    python3 fetch.py                       # resumable; exit 75 = stopped, run again
    python3 score.py --completeness-only
    python3 score.py                       # writes results.json
    python3 leads.py                       # low-cloud gap by lead day, writes by-day.json

The folders are fixed: the cache is `~/early-look-cache` and results go to `~/early-look-out`. The cache must be
outside any git repository. `--max-cost` (default 7500) is cumulative over the cache.
`score.py` stops when over 10% of screen answers are missing at any event and lead.

`leads.py` is exploratory, done after the check, and is not part of its pass mark
(`docs/engineering/forecast-horizon-story-plan.md`).

## Readings of points the plan leaves open

- Missing share: per event and lead, over screen answers; missing means the early answer, A or B is absent.
  Statistics use samples that have all three.
- A null low cloud inside the three-hour building-trend window makes the point missing. Sunward mid or high
  absent means no canvas, as in production; observer mid or high absent is 0.
- Persistence uses the run's own day 0 with the run's (T+5 azimuth) sunward points.
- Strict changes the forecast answer only, not outcome A.
- B: sunward low is read at the region mean position's event hour; percentiles are linearly interpolated over
  the distinct target dates; the 25 to 42% check is applied to screen shares for the screen verdict and to
  pooled region shares for the region name.
- Test (d): raw bad-way share at most 25%, and the month-and-lead matched bad-way lift below zero.
- Bootstrap: moving blocks of seven calendar days, B classes held fixed, one set of draws per level and event
  shared by the pooled and per-lead figures.
- A word that is "cannot be judged" does not pass; the other word can still be shown alone.
- Agreement with the 20% rule maps GO, MARGINAL, STANDDOWN to Promising, Unclear, Grim.
