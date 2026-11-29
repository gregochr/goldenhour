### Changed — the map's place card docks on a laptop

Choosing a place on the map no longer opens a floating card that can cover the place itself. On every width
but the phone the card is now a panel docked to the right of the map, full height, with a fixed header (the
name, a bookmark icon and a close button), a scrolling body and fixed actions (Zoom to it, Show in This week).
The whole write-up shows, set in the app's reading type instead of a clamped italic; the sunrise and sunset
event box is gone from the header (the app bar already names the window) in favour of the rating and a quiet
"sunrise tomorrow"; Leave by reads "Leave by 06:51 · arrive 07:38"; and the topics are one line of text.
The map keeps its view and pans only when the chosen place would sit under the panel, under the right-hand
controls or within 60 pixels of an edge. A two-pixel ring marks the place and pulses twice. The right-hand
controls, the legend note and the map's footer slide clear of the panel and back, and the map's place labels
treat it as an obstacle. Escape and the close button both close it and return focus to the marker. The phone
card is unchanged. The bookmark button in the panel is the mark alone, its state carried by its hidden words
("Bookmark Saltburn", "Remove bookmark Saltburn") rather than `aria-pressed`, as the other bookmark buttons do.
The guide's map, getting-started, this-week and related pages say "place panel" where they said "callout".
