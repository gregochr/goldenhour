### Refactor — windowFirstCards.js's long functions become named steps

`buildWindowCards` in `frontend/src/utils/windowFirstCards.js` now reads the lens once and builds each card from small named steps in the same file (event summary lookup, lead and kicker, worn verdict, spot populations, removed-rated counts, mean, movement, confidence, pick and the grouped card fields). Existing exports and every card are unchanged; the new steps are exported for tests only. The file leaves the complexity and function-length lint baseline (suppression sum 408 to 404 on main as of this change).
