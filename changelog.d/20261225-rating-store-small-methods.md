### Changed — saving a sunrise or sunset rating is split into smaller methods

No behaviour change. `OutcomeRatingService.rate` checks the request, the date and builds its reply in named
private methods, and `OutcomeRatingStore` has one `upsert` that takes a `RatingWrite` record instead of three
overloads, clearing five code-metrics findings (budget sum 45 to 40). New tests pin every write mode, the
statement arguments, the order of the refusals and the log lines.
