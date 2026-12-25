### Changed — the briefing provider's fetching and reach side are hooks of their own

`WindowFirstBriefingProvider` now takes its briefing, ratings and travel days from `useBriefingFeeds`, its drive times
from `useHomeReach` and its regions and origin from `useRegionOrigin`. The requests, their order and everything the
context serves are unchanged; new tests pin the request order.
