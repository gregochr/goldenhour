### Refactor — useOutcomeRatings.js's long functions become named steps

The pure steps of the "How was it?" ratings hook (key and entry shaping, the merge of a read with local writes, the optimistic, stored and rolled-back `mine` maps, the date-coverage checks) moved into `outcomeRatingsModel.js`, and the hook body split into named read and write steps. No visible change.
