### Changed — favourites and guide providers split into smaller pieces

Frontend debt plan, batch R12. `FavouritesProvider` now composes a session hook, a list hook and a writes hook,
`GuideProvider` a doors hook and a follow hook, and `FavouriteToggle` takes its words and its pressed state from
module helpers. `setStar` takes `{ undo, group, focusBack }` as one object. No behaviour change; five lint
suppressions are gone.
