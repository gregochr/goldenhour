### Refactor — App's map date domain moves into its own hook

The Map's date domain (the selection and its two flags, the visible locations, the dates a window can be drawn for, the automatic pick, today and tomorrow, the aurora offer, the map chunk's preload and the date the pane is handed) moved out of `App.jsx` into `hooks/useMapDateDomain.js`, with no visible change; `App.jsx` falls from 473 to 426 counted lines and `AppInner` loses its `max-statements` suppression row (frontend sum 325 to 324 on main as of this change).
