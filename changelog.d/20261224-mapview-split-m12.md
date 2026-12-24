### Refactor — MapView split, step M12

The Map's tide gate, its viewport hand-off and the Tide button's pulse moved into `useMapTide`, the labelled spots and
big-seas chips into `useMapSpots`, and the Tide strip's model into a helper. Nothing a reader can see or do changes.
