### Refactor — MapView split, step M10

The map view's window list (the places in scope, the sunrise, sunset and night rows, and the verdicts read off them)
moved into `useMapWindowEvents` and `mapWindowRows`. Nothing a reader can see or do changes.
