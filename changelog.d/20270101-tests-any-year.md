### Fixed — tests no longer depend on the year

The date-label tests of the weather calls and daily spend charts (the long ranges included) pin the clock to their fixtures' year, and each chart has a test for last year's dates in a new year.

The map chrome smoke test now waits for the map to settle before judging the toolbar (the Tide button is drawn only with a coast in view, and which place is best changes with the date), and also runs on a coastal place.
