### Refactor — windowFirstCards.js's long functions become named steps

`buildWindowCards` in `frontend/src/utils/windowFirstCards.js` now reads the lens once and builds each card from small named steps in the same file (event summary lookup, lead and kicker, worn verdict, spot populations, removed-rated counts, mean, movement, confidence, pick and the grouped card fields). Every exported name and return value is unchanged, so nothing looks different on screen.
