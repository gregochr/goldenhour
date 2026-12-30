# Places forecast for one light only

Owner, 2026-12-30: "Y, make those two changes". Frontend only (plus guide and reference docs).

## 1. Problem

A location's **Light** setting (`solarEventType`) can hold Sunrise without Sunset, or the reverse. The briefing then
builds no slot for the other light (`BriefingService`, `LocationEntity.supportsTargetType`), so nothing is ever scored.
On that window the place card says "Not scored yet", promising a score that never comes, and the map leaves the place
out with no explanation (only the admin "? unknown" toggle draws it). Reported on Steel Rigg & Winshield Crags, sunset.

## 2. Rule

One helper beside `forecastFor` in `utils/locationTypes.js`: `oneLightWord(location, eventType)` returns `Sunrise only` or
`Sunset only` when `eventType` is `SUNRISE` or `SUNSET`, the place is not a wildlife-only hide and `forecastFor` is false;
otherwise null. It is the server's own rule, already mirrored by `forecastFor`; no new derivation.

## 3. Place card

- The verdict line and the window cells print the word where they printed an unrated word. `windowState`'s precedence is
  unchanged: high water, travel day, a rating, comfort, outside picks still come first. A row the weather ruled out stays
  Poor (a place whose setting changed can hold old rows).
- Holds for past windows ("Sunrise only", never "Not scored").

## 4. Map label

- `useVisibleLocations`: such a place passes the rating stage under **Any** and is hidden under Maybe and up and Worth it.
  It is not a hidden Poor place and is never counted as one. A named or coastal exemption that passes it today still does.
  Every other filter narrows it as usual.
- Only when the window has something rated or ruled out (over `locations`, not the filtered pool): on a travel day, a
  window with no forecast, or before scores load, these must not be the only labels on the map.
- It is not "unknown": `hasUnrated` excludes it, so the admin toggle never looks usable and reveals nothing.
- Style: the existing quiet grey unrated plate with its hollow ring. No new colour, no new mark. The label's accessible
  name and the tooltip say "Sunrise only" where they would say not rated.
- Priority: no rating sorts last already, so it only takes space no rated place wants.
- Rated counts, the heat field, the hatch, the List, best picks and the region verdicts do not change.

## 5. Docs

Amend `screen-spec.md` (place card, map labels) and `reference/map-tab.md`. The guide's `○ Not rated` entry in
`landing/guide/reading-the-forecast.html` gains one plain sentence, following `website-editorial-guide.md`.

## 6. Tests

The helper (each light, both, ALLDAY, empty, string, hide, astro and high water); card headline, cell, past, ruled out,
rated and travel day; pool under each filter, nothing-rated window, toggle off/on, `hasUnrated`, hidden-Poor count; label
accessible name and tooltip; a rated neighbour keeps its space.

## 7. Corrections from the plan review (these win over the text above)

1. **Shown under Any and Maybe and up**, hidden only under Worth it (`minStars < WORTH_IT_FLOOR`, the served tide fact's own
   exemption): the default filter is Maybe and up, so "Any only" would leave them missing for most readers.
2. **Never in the tide count.** They have no tide fact for the window, so they would count as aligned. Leave them out of both the
   strip's pool and `tideGatePool`.
3. **Last in line for space.** The spot carries its one-light word. `chipCandidates` leaves such a spot out of the
   best-per-region, topic, warning and budget passes and appends the in-view ones after everything else, in the usual order,
   within what is left of the zoom's budget. A selected place and Ask's picks keep their guarantee.
4. **Legend.** The hollow ring's key covers both cases: "no rating for this window" (the hatch keeps "not rated yet").
5. **Card.** On such a window no Pro door for Red Sky/Golden Hour and no region reason line under the word.
6. **Admin toggle.** The one-light answer is given before `showUnrated`, so the toggle never changes them. `named` (a door's exact
   set) still passes.
7. **Guide.** The sentence goes with the map labels or the place card, not the `○ Not rated` graph entry.
8. The label name and tooltip say nothing for an unrated place today, so "sunrise only" is an addition: after outside picks, a
   rating and ruled out. `buildSpot` sets the word.
9. "x of y shown" may rise; "n rated" does not.
10. The "something rated or ruled out" test is one memoised pass over `locations` in `useMapPlacePools`; do not reuse
    `fillerHasRatings`.

## 8. The "not rated yet" hatch (owner, 2026-12-30: "Yes to removing the diagonal")

The hatch still surrounded a one-light place on the other window, promising a rating that never comes. This replaces
section 4's "the hatch [does] not change". `heatSpots.windowState`: a place with `forecastFor` false for the window's
light, and no rating and no stand-down, reads `na` (takes no part) instead of `unrated`. Gated, rated and stood are as
before; both-light, ALLDAY and unset places are unchanged. Every producer of unrated points reads that state (map
field, This week thumbnails, shaped grounds, past windows, the "none rated yet" wording), so there is one change. A
window nothing has rated or ruled out on an unshaped thumbnail is still hatched whole: that is about the window, not
a place.


## 9. Labels only when zoomed in (owner, 2026-12-30: "Y, only show them when zoomed in")

Production holds 81 such places (56 sunrise only, most of them along the coast; 25 sunset only), so a wide sunset map would
fill with grey labels. `chipCandidates` appends them only at zoom 10.5 and above (one named constant beside the other
label zooms; the owner's Steel Rigg screenshot was at about 10.9). At every zoom, a selected place, an Ask pick and a place a
door names (its exact set) keep their label, and a place a selected topic marks keeps its badge. The pool, the counts, the
filters and the card do not change.
