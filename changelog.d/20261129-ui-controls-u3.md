### Changed — one disclosure mark, one menu mark, one "go" mark and one segmented control (UI controls U3)

Everything that opens in place now shows the same drawn chevron (`Chevron`) on a whole-row button with
`aria-expanded`: the map's Hot topics and Tide panels, a Coming up entry, the place card's "Every event here", the
outside-places list, the aurora banner toggle, four-day sheet rows, the Operations trees and the heat strip's quiet
days. The words "Open", "Close" and "Details" beside those toggles are gone; each toggle is now named for what it
holds (for example "Hot topics", "Tide", "Aurora alert") and `aria-expanded` carries the state. Panels docked to the
bottom of the map point up when closed. Menus and popovers (Regions, Filters, Legend, the window pill, Best bet and
the Runs date) share one filled caret that never turns. In-app "go" links read `›` after the label ("Show on map ›",
"Run detail ›"); external links keep `↗`; table sort arrows are `↑` / `↓`.

The map filters' pick-one rows, the place sheet's drive, rating and type rows and the Layers tide mode are now the one
segmented control (1 px box, 9 px radius, 34 px tall, gold tint when selected), and the stand-down and unknown
toggles are chips. The `?` on the lens bar and the This week heading is the compact guide link on a phone, by prop
rather than by parent override. The guide's wording for the changed marks is updated.

Guide screenshots retaken from this build, so they show the new marks: the map (Wednesday sunrise), the map on a
phone, the place panel, Ask beside the map, the open warning row, the phone and desktop tops of This week, and the
Further ahead filters and December list. The annotated tide, window-control and Further ahead tide crops, and the
shots that need Hot topics, an aurora alert or a quiet day, are kept as they were until they can be redrawn with
their pins and key.
