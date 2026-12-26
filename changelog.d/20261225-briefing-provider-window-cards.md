### Changed — the briefing provider's served briefing, event list and window cards are their own hooks

`WindowFirstBriefingProvider` now takes the briefing a reader is served from `useServedBriefing`, the
events rendered and travel dates from `useUpcomingEvents`, and the window cards, heat strip and pane items
from `useWindowCards`. The strips that keep Pro fields off a Lite reader's page are in
`utils/liteBriefing.js`. No behaviour change (frontend debt plan R14, part 2 of 3).
