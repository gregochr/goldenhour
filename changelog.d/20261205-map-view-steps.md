### Refactor — MapView.jsx's long functions become named steps

The nested memos, callbacks and effects in `MapView.jsx` that were over the complexity and length limits (the rating accessor, the stand-down ground, one label spot, the Ask-pick and topic-ring additions to the label list, the plan-door landing, a Find pick, the topic door and the warning lens's camera) now call small named steps, and their pure decisions moved into `utils/mapViewModel.js` and `utils/mapDoorPlans.js`. No visible change.
