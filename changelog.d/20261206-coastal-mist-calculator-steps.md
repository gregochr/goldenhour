### Refactor — CoastalMistCalculator's calculate method becomes named steps

The coastal mist calculator's `calculate` now reads each of its four readings through its own small private step, with no change to any band, reading or rounding. The code-metrics budget falls by 2 (249 to 247 on main as of this change).
