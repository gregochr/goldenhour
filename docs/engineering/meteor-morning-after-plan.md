# A meteor shower stays listed until its best hours end

**Status:** planned 2026-12-31. One PR, after `further-ahead-keep-dates-plan.md` merges.

## Why

A peak is stored under its evening date, so the almanac drops it at UK midnight. The Quadrantids (3 Jan, best 04:00 to
dawn on the 4th) vanish from Further ahead about four hours before they are worth watching. Owner, 2026-12-31: "Keep
them till morning".

## Rule

A meteor entry is listed until the end of its best hours: the end `MeteorMoonGate` already parses (a clock time, or civil
dawn). Its stored date, id, watch key, title and date text do not change. After midnight it reads `now`.

## Changes

1. `AlmanacEvent`: an optional `listedUntil` instant, null for every other source. It is not part of the id and is not on
   the wire (a `ComingUpEntry` does not gain a field).
2. `MeteorMoonGate`: expose the window's end for a shower and night, through the one existing parser; empty when unusable.
3. `MeteorAlmanacSource`: also asks for the night before `from`, and emits it only with a `listedUntil`; the service
   decides. No other source's range moves.
4. `AlmanacService.assemble`: eligible when `endDate` is not before `builtFor`, or `listedUntil` is after the injected
   clock's now.
5. The day cache: a cached feed holding a carried-over entry stops answering at that entry's `listedUntil`. The fuller-feed
   guard must not count an expired entry, or the old feed would be kept for ever as "fuller" than the correct rebuild.
6. Rewind builds use the rewound clock, as now.
7. Client: check, and change only if needed, that an entry dated yesterday draws its row, `now`, month heading, bookmark
   mark and watching count, and that its "dark-sky spots" button opens something real or is not offered.
8. Ask: check what the snapshot does with an entry dated yesterday. It must not call it tonight's.

## Accepted

- This week's lane still goes at midnight: the strip has no column for yesterday.
- A page left open drops the row at its next feed fetch, not at the minute.

## Tests

Pinned clocks: 23:59 on the 3rd, 00:01, one minute either side of dawn on the 4th; an evening shower ending 23:00 or
02:00; BST for the Perseids; New Year (a peak on 31 Dec read on 1 Jan); the cache turning over at `listedUntil`; a failed
source at that moment; every non-meteor type still dropped at midnight.

## Amendments after review (2026-12-31; these win over the text above)

- **Carrier.** No new field on `AlmanacEvent` (a golden JSON test pins its properties, and it would join equality). Add a
  default `AlmanacSource.listedUntil(event)` returning empty; the meteor source overrides it from the event's date and
  `meta.bestHours`, through `MeteorMoonGate`. The accessor guards a null or throwing parse: unusable hours mean empty.
- **Cache.** `CachedFeed` stores the earliest carried expiry (null when none). Past it, the feed counts as another day's
  feed in `answers`, `isFor` and `isFullerThan`, so it is replaced unconditionally, as at midnight, even by a thinner
  build (which then gets the existing short retry). Both slots. "Today" and "now" come from one instant.
- **Open page.** `useComingUpFeed` refetches when the tab becomes visible while a held meteor row is dated before today.
  A page left visible all night may keep the row until then.
- **Watching count.** `watchedDates.js` counts a watched entry that is still served, whatever its date, so the count and
  the row's mark agree. The lane rule there does not change.
- **Dark-sky button.** A past single-day entry draws no door at all (not a disabled "gone" chip, not a live button).
- **Ask** (accepted, with a test): `AskSnapshot.timeline` and `isLiveOn` still leave the entry out after midnight. As today.
- **Not adopted:** keeping every shower until civil dawn. The owner was told rows go when the best hours end. A shower
  ending before midnight (the Draconids) still leaves at midnight, by the ordinary date rule.

## Addition: the moon % is always shown (owner, 2026-12-31: "always show the moon % in the meteor panel")

- `SkyEntryEnricher.meteorFacts`: every meteor entry with a `moonIllumination` gets a moon fact, major or minor shower.
  Washed out keeps today's wording ("moon 78% lit — washes out all but the brightest", accent). Under
  `MeteorMoonGate.DARK_MOON_PCT` (25): "moon 14% lit — dark enough", base. Otherwise "moon 40% lit", base; the
  detail sentence already says when it is down, sets or rises. No figure, not washed out: no fact, never an invented one.
- The figure is the served one (mean over the best hours). Nothing is derived on the client, and the threshold is
  read from the gate, not repeated.
- The detail sentence does not change (Ask reads it and caps its length).
- Tests: 0%, 24%, 25%, 49% moon down, washed out, missing figure, a minor shower. Update any reference doc or guide line
  that says the moon is mentioned only when bright.
