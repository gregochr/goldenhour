### Engineering — MapView: layout measurements move to useMapMeasurements

`MapView`'s measured layout state (the two bottom-left strip heights, the map pane's width with its `ResizeObserver`, and the reach-rings toggle) now lives in `hooks/useMapMeasurements.js`, and the counts footer's lift and its layout effect live beside it in `useFooterLift`. A pure extraction with new hook tests: no behaviour, prop, copy or CSS change.
