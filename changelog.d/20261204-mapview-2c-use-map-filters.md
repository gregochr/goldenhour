### Engineering — MapView: filter state moves to useMapFilters

The map's reader filters (place types, rating floor, unrated, stand-down and dark sky) and the two storage keys behind the floor and the stand-down lens now live in `hooks/useMapFilters.js`, which exposes named actions for each persisted change. `MapView.jsx` reads the values from the hook. No behaviour, copy, CSS or storage-key change.
