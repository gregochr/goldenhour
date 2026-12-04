### Refactor — MapView's top-left chrome and window control become their own component

The window control (portalled into the map view's header), the Best bet line, big seas, topic and warning chips, the warning lens strip and the Find rows now mount from `MapTopLeftChrome.jsx` (code-quality plan, Phase 2f-5); all their state and the Escape order stay in `MapView`. No visible change.
