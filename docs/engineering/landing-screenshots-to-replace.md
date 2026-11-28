# Landing and guide screenshots to replace

Internal checklist (see `website-editorial-guide.md`, rule 3). Replace each with a production
capture when a suitable photographic forecast arrives, keep the file name, width/height
attributes and alt text accurate, then tick it off here. When a home-page capture is real, drop
"Example forecast." from its caption.

## Home page (`landing/index.html`) — captured from a local build with made-up ratings

- [ ] `guide/shots/this-week-phone.webp` — hero, This week on a phone (also used in the guide)
- [ ] `guide/shots/map-phone.webp` — hero, the map view a card opens (also used in the guide)
- [ ] `shot-ahead.webp` — Further ahead, in the planning section (its caption carries no
  "Example forecast." because it shows known dates, not a weather forecast)

The Hadrian's Wall images (`field-*.webp`) are genuine historical captures and the owner's own
photograph. Never replace them.

## Guide placeholders (`landing/guide/`) — hidden on the public site until captured

These figures hold a striped `.ph` block instead of an image; `guide.css` hides them
(`.shot:has(> .ph)`). Filling one: see `landing/README.md`, "Filling a placeholder screenshot".
The figure ids are pinned by `frontend/src/test/guideShotPlaceholders.test.js`.

- [ ] `finding-places#shot-find-open` — the Find panel with results
- [ ] `your-places#shot-star-toggle` — Bookmarked button and the Undo message
- [ ] `night-sky#shot-banner` — the Pro aurora banner
- [ ] `map#shot-tide-match` — tide panel on a good match
- [ ] `further-ahead#shot-warn-coming-up` — a warning entry in Further ahead
- [ ] `weather-warnings#shot-warn-ask` — an Ask answer that mentions a warning
- [ ] `weather-warnings#shot-warn-stale` — the out-of-date warnings line

No visible link or sentence points at these hidden figures (audited 2026-11-28; the one link,
weather-warnings → `further-ahead#shot-warn-coming-up`, was removed). One indirect route
remains: `guide/moved.js` sends an old `planning.html#shot-warn-coming-up` bookmark to
`further-ahead.html#shot-warn-coming-up`, which lands at the top of the right page while the
figure is hidden. When filling a placeholder, restore any "See …" link you want to it.

## Guide screenshots likely from local builds (confirm, replace when convenient)

Committed with the one-screen and screen-spec series (2026-11-24/25) and probably captured
locally: `ask-on-map`, `further-ahead-filters`, `further-ahead-list`, `further-ahead-tide`,
`map-hot-topics`, `map-sunset`, `map-tide`, `map-window`, `open-map`, `quiet-days`,
`this-week-days`, `this-week-top`, `this-week-warning`, `your-places-row` (all in
`landing/guide/shots/`). Their guide captions describe the interface only and make no claim about
the forecast, so they are not misleading as they stand.

## Guide screenshots that show the old floating card on a laptop (place panel, 2026-11-28)

The docked place panel (`map-place-panel-plan.md`, P1) replaced the floating card on every width but the phone.
These were captured before it and still show the card; the guide sentences around them already say "place panel".
Retake each from a local build, caption it by what it shows ("Example forecast." only for illustrative ratings), keep
the file name and the figure id:

- [ ] `guide/shots/warn-callout.webp` (`map#shot-warn-callout`) — the panel with a warning chip, cropped to the panel;
  its alt text and caption still say "map card" and change with the new capture
- [ ] `guide/shots/map-place-panel.webp` — NEW: the docked panel with the place ringed, 1600px wide; add the figure to
  `map.html#places` (and its id to `guideShotPlaceholders.test.js` if that test pins the guide's figures) when taken
- [ ] check `guide/shots/map-sunset.webp`, `map-tide.webp`, `map-window.webp`, `open-map.webp`, `warn-map-open.webp`
  and `ask-on-map.webp` for a floating card on a laptop frame; `map-phone.webp` is the phone card and is unchanged
