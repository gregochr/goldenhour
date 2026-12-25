### Refactor — MapView split, step M14

The Map's scope (planning area or Everywhere, the sub-region frame, a region jump) and its frame bounds moved out of
`MapView` into `hooks/useMapScope.js` and `utils/mapFrame.js`. No change to what a reader sees or does.
