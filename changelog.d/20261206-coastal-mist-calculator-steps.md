### Refactor — CoastalMistCalculator's calculate method becomes named steps

The coastal mist calculator's `calculate` now reads each of its four readings through its own small private step, with no change to any band, reading or rounding. The code-metrics budget falls by 2 (251 to 249 on main as of this change).
