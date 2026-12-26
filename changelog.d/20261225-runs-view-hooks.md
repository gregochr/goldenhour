### Internal — The Runs view split into hooks and pure helpers

`RunsView.jsx` is now wiring and one shell. The address, the served views, focus and the start outcome are hooks; what a
selection shows is a pure function (`utils/runsSelection.js`). No behaviour change. Its complexity and statement
suppressions are gone.
