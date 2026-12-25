### Changed — the Operations list panes are split into parts

Locations, Regions, Users and Tides draw their grid and pagination through one shared `PagedDataGrid`, and the three
with filters share the no-match state (`NoMatch`). The tools rows are their own components, the Tides list has its own
pane and filter hook, and the tide panel's two long sections are components. Nothing looks or behaves differently.
