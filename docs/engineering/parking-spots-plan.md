# Parking spots: more than one place to park, and the walk from the car

Status: **S1 (server, Operations form, the served fields) merged as #2733; S2 (leave by, the place card) is in this PR.**
Both parts approved by the owner 2026-12-27, and the user guide paragraph the same day. Example places are invented.

## Why

A location holds one drive point (`locations.drive_point_*`, V221). Many places have two or three sensible places to park:
a second car park when the first is full, or another for a different part of the shore. Today those can only be described in
the admin-only access note. And "Leave by" allows a flat 20 minutes from parking to being ready (`SETUP_MINUTES`,
`utils/leaveBy.js`), which is too short when the walk itself is 30 or 45 minutes.

## What the reader gets

1. **Leave by allows for the walk**, where an admin has recorded one. It shows wherever Leave by already shows, so not to Lite
   readers, who have no drive times.
2. **"Other places to park"** on the place card, for every signed-in role: each with its name, when to use it, the walk, and a
   Directions link.

## The model

**The main spot stays `locations.drive_point_*`.** Drive times, reach, Leave by, the amber go button and the 422 routability
guard keep reading it and keep their meaning. With no new data entered, nothing changes on any screen.

**Walk from the main spot:** nullable `locations.drive_point_walk_minutes`, 0 to 180, `updatable = false`.

- It needs a drive point. A place whose own pin is the car park cannot record one; the form says to set a drive point there.
- The four drive-point columns are written in **one** UPDATE (extend `LocationRepository.updateDrivePoint`), so no statement
  leaves a walk without a drive point. The service enforces that rule, as V221 leaves its all-or-none rule to the service; the
  database checks only the 0 to 180 range.
- Clearing the drive point clears the walk. Changing its **coordinates** clears it unless the same save gives one. A rename
  keeps it.
- ⚠️ `DrivePointChange.changed` is record equality on name and coordinates, and the client's `drivePointPayload` sends nothing
  when neither moved. A walk-only change must still be sent and applied, and must **not** call `invalidateDriveTimes`.
- On the request, `drivePointWalkMinutes` null means "leave alone", as every other field; `clearDrivePointWalk` removes it.
  Both together is a 400, and so is a walk with no resulting drive point.

**Other spots:** a new table, `location_parking_spot`.

| Column | Rule |
|---|---|
| `id` | identity |
| `location_id` | FK, `ON DELETE CASCADE` (there is no delete endpoint; this covers manual SQL) |
| `name` | required, 120 characters |
| `latitude`, `longitude` | required; `DrivePoint`'s rules: world range, and within 25 km of the pin |
| `when_to_use` | optional, 80 characters |
| `walk_minutes` | optional, 0 to 180 |
| `position` | `CHECK` 0 to 3, unique per location; so at most four |

- Its own entity with a plain `location_id`, and **no collection on `LocationEntity`**: that would put it under whole-entity
  saves and into the add and update responses, which return the raw entity.
- Saving a changed list: bulk delete by location, flush, insert at 0..n-1. Updating positions in place breaks the unique
  constraint part-way. An unchanged list writes nothing.
- Reading: one query for all spots, passed as a map to `LocationDtoMapper.toDtoList`, as `subRegions` is. Never one per place.
- On the request, `parkingSpots` absent means "leave alone", `[]` means "remove them all".
- Names differ from each other and from the main spot's. No spot has the main spot's exact coordinates.
- **All checks run against the location as this request leaves it**, so an admin can move the pin and fix a spot in one save.
  A pin move that strands a stored spot is refused with a new message naming the spot.
- Clearing the main spot keeps the others; the pin becomes the destination again.

`LocationDto` gains `drivePointWalkMinutes` and `parkingSpots` (empty list, never null). Both are the same for everyone, so they
ride the shared `/api/locations` payload.

**No drive time is measured for the other spots.** They are normally within a few minutes of the main one, and each would add
a destination per reader to the drive-time matrix. The card never shows a drive time beside one.

## Leave by

    allowance = max(20, walk + 10)      walk not recorded: 20, as today

A walk of up to 10 minutes changes nothing, 45 gives 55, and Leave by is never later than today. The 10 is time to set up.

One exported function, `setupMinutesFor(walkMinutes)` in `leaveBy.js`, holds this; null or non-finite gives 20.

**The walk travels with the drive minutes it belongs to**: `walkMinutes` sits beside `driveTo` on the reach entry. If the minutes
were not measured to the drive point it is null.

⚠️ **Every step on the way names its fields one by one, so each one drops the walk until it is changed.** All of these:

| Carries it | What to change |
|---|---|
| `ReachService` / `ReachEntry` | set with `driveTo` |
| `hooks/useHomeReach.js` | rebuilds each entry; without this no home reader gets the walk |
| `hooks/useForecasts.js` `buildLocations` | copies a fixed list; add `drivePointWalkMinutes` **and** `parkingSpots` |
| `utils/planOrigin.js` `originReachMap` | takes the walk from the roster, only for places with a drive point |
| `utils/windowFirstSpots.js` `addReach` | copies named fields onto the spot (it computes no Leave by itself) |
| `utils/askModel.js` | reduces the entry to a number; both the solar and night cards need the walk |
| `hooks/useMapReach.js` → `MapCanvasLayers` → `placeActionProps.js` → `MapPlaceActions` → `placeGo` → `calloutFacts` | a `walkMinutesFor` alongside the existing reads, and `placeCardPropTypes.js` |

| Computes with it | |
|---|---|
| `components/WindowSpotCard.jsx`, `utils/bestReachLine.js` | `leaveBy` |
| `utils/mapCallout.js` | `leaveByParts`, `arrivalTime`, and the fact's own `setupMinutes`, which is spoken ("arriving 20 minutes before") |
| `utils/locationSheet.js` `departureWithDay`, `utils/mapDrilldown.js`, `utils/askPlan.js` | through `leaveByParts` |
| Plan's page | through `placeGo`; check it adds nothing of its own once it is merged |

⚠️ **Remove the `setupMinutes` default from all three functions** (`leaveBy`, `arrivalTime`, `leaveByParts`). Left alone, a missing
argument becomes NaN: the time vanishes from one surface and `Intl` throws on another. So a missing argument throws a clear error
under test and falls back to 20 in production. Grep for new callers before starting.

`driveFits` (`mapPlaceGo.js`) is **unchanged**: it checks that the minutes were measured to the place the button navigates to, not
whether there is time. When it is false the walk is dropped with the minutes. The reach filter ("within 1 hour") stays about the
drive and does not add the walk.

**Say why the time is earlier**, only where the walk raised the allowance. The leave fact carries `walkMinutes` in that case, and
the go button's second line becomes "Arrive 07:26 for a 45 min walk, 1h 10min drive to Example Farm" (comma-joined, as now).
Arrival and walk come first, so a long name is what gets cut. The line also starts the button's accessible name; test both.
Elsewhere the time alone changes.

## The place card

A block, "Other places to park", in `MapPlaceBody`'s `rest`, **directly above the admin's Getting there section**, which stays
last. On the phone it is in the full view only, never the first view. Each row: name, `when_to_use`, "8 min walk", and a link.

- Nothing at all when there are no other spots, and hidden on past windows.
- The link is `.wf-btn wf-btn--quiet` at `--h-ctl`, reads "Directions", opens `directionsUrl(lat, lon)` in a new tab with
  `rel="noopener noreferrer"`, and is named "Directions to {spot}. Opens maps in a new tab." The amber button stays the one
  primary (`screen-spec.md` C4). No `controlsStandard` allowlist entry.
- Amend `screen-spec.md`'s place-card lines (order of the scroller, first and full view) in the same PR.

## Operations

In the location form, under the drive point:

- **Walk from here** (minutes) for the main spot.
- **Other places to park:** add, edit, remove, reorder.
- **Make this the main spot** swaps the two: name, coordinates and walk. It is an edit in the form, saved with everything else in
  **one** payload: new drive point, its walk (or the clear flag), and the full list. The old main spot joins the list with
  `when_to_use` empty. With no main spot, the chosen one becomes it. Different coordinates invalidate drive times as now.
- **Paste coordinates** ("55.1234, -1.5678") for any spot, with a name typed beside it. Today the field accepts only a village or
  postcode, so an exact car park cannot be entered. `DrivePoint`'s rules are the only bounds; 25 km already catches a swapped pair.

**Road check for other spots.** `DriveRoutabilityGuard` returns early unless the drive point or pin is touched, so this is new:
check only spots whose coordinates are new to the location (not already stored as a spot or the main one), in one probe with
several destinations. A spot becoming main is always checked. If routing is down the save goes through, as today. ⚠️ The form shows
every 422 as the *drive point's* error (`useFollowedSave.js`, `useLocationAdd.js`), so the answer names the spot and carries a
marker that puts the error on its row.

## Phases (one PR each, after Plan)

**S1, server and Operations.** Migration, entity, writes, DTO, validation, road check, the form, pasted coordinates, `walkMinutes`
on the reach entry. No reader-facing change.
Tests: Testcontainers for the checks, cascade, cap and reordering; a walk-only change is saved and keeps drive times; a rename keeps
the walk and a move clears it; a swap invalidates drive times; pin move with and without the fix in the same save; absent versus
empty list; other save paths write none of the new columns; a refused spot's error lands on its row.

**S2, Leave by and the card.** The allowance everywhere, the button's second line, the card block, the user guide.
Tests: **one contract test starting from raw `/reach` and `/api/locations` answers**, not hand-built entries, for home and away
origins, asserting the same Leave by on every surface above for a 45-minute walk; 10 and 11 minutes at the boundary; no walk matches
today to the minute; the block absent with no spots, on a past window and in the phone's first view; one primary button.

S2 has the full UI review cadence, with phone and desktop pictures. The guide sentence about Leave by goes to the owner before
it is written (`website-editorial-guide.md`).

**Docs with the code:** `platform.md`, `map-tab.md`, `api-endpoints.md`, `database-migrations.md`, `architecture-decisions.md`
(the allowance is a client derivation, so it joins the licensed list), `screen-spec.md`.

**Role gating:** none new. Writes are ADMIN, as the location endpoints are.

## Not in this

Drive times to other spots; choosing a spot per reader; car park charges, opening or gate times; causeway warnings
(`tidal-access-plan.md`, parked by the owner); moving the text of access notes into spots automatically.
