### Refactor — the rating block and the place-body state are under the size limits

`OutcomeRatingBlock.jsx` and `usePlaceBodyState.js` are split into named pieces (a focus-and-press hook, the two
layouts' parts, pure functions for the hook) with no change in what they draw, focus or ask for. Their five lint
exemptions are gone.
