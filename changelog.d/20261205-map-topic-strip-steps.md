### Refactor — MapTopicStrip.jsx's long component becomes named parts become named steps

The map view's hot-topics strip keeps its export, props and markup, but its row, bar, label and tide-detail wording now lives in `mapTopicStripModel.js`, its header and grid pieces in `MapTopicStripHeader.jsx` and `MapTopicStripGrid.jsx`, and its focus and height effects in `useTopicStripEffects.js`. Nothing visible changes.
