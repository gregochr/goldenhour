### Refactor — RegionManagementView.jsx's long component becomes named parts and steps

The Regions view's data loading, panel state, optimistic toggle and panel actions moved into same-file hooks, its pure decisions (optimistic toggle, decoration split, off-group selection, labels, keys) into `regionManagementModel.js`, and the panel body's Add / Rename / Edit base / region switch into `regions/RegionPanelSlot.jsx`. Nothing visible changes; the view's lint suppressions fall (341 to 338 on main as of this change).
