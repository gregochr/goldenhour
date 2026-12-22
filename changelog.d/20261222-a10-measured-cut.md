### Docs — the last cut for App.jsx is measured and chosen

The split plan's A10 row now names the cut, from a prototype of each candidate: three stateless children
(`AppScreen`, `AppMain`, `AppOverlays`) that take `AppInner` from 157 counted lines to 73 and clear both of
`App.jsx`'s remaining suppression rows. No code changes.
