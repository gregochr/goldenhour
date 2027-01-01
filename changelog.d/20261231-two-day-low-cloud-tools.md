### Added — tools to measure low cloud two days ahead

- `scripts/low-cloud-blend/twoday_*.py` and `data-twoday/`: the extraction, airport truth and pre-registered scorer for
  `docs/engineering/two-day-low-cloud-plan.md`. Measurement only; nothing is scored yet and production is unchanged.
- The extraction follows Open-Meteo's own grid cells (`cell_selection=land`) and gap filling, checked against its
  live API on forecasts only.
