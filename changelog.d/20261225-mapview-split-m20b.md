### Internal — MapView split M20b: the map's selection

The map's selected place moved out of `MapView.jsx` into `hooks/useMapSelection.js`: its state and what remembers
how it was chosen, and what selects, closes, steps back to Ask and returns focus. No behaviour change.
