### Refactor — MapView split, step M9

The map view's two clock timers and the render keys they bump moved into `useMapClockTicks`. Nothing a reader can see or
do changes.

Tests added in review pin what each timer leaves behind, the deadline timer's slices, the 50 ms wait past a boundary
and re-arming on a new Big seas list.
