# Further ahead keeps every date until it has passed

**Status:** planned 2026-12-31. One PR, frontend and docs only.
**Supersedes:** the "graduation" rule, `one-screen-plan.md` D5 (2026-11-24) and its 2026-12-20 runs exception.
**Restores:** the owner's rule of 2026-10-27 (`coming-up-near-term-plan.md`): every event that has not ended keeps its row.

## Why

Owner, 2026-12-31, on Sunday's Quadrantids showing as a This week lane but missing from January: every dated event stays
in Further ahead until it has expired, because the row's panel holds the detail (best hours, direction, rate, the moon
when it matters, Watch this date). Hiding it also removed the Night sky filter chip.

## Rule

Further ahead lists every entry the server serves (after the existing reconcile against the polled Met Office warnings).
The server already drops an entry once `endDate` is before today, so nothing on the client decides expiry. A date in the
forecast shows twice on purpose: its lane says what is on that day, its row explains it. Weather-driven topics (aurora,
mist, dust forecasts) are not almanac entries and still have no row.

## Changes

1. Delete the mechanism, not just its effect, since nothing is hidden any more: `NEVER_GRADUATES` and `isGraduated`
   (`utils/comingUpFeed.js`); the filter and parameter in `hooks/useListedFeed.js`; `graduatedIds` / `setGraduatedIds`
   through `useFurtherAheadFeed`, `useShellFurtherAhead`, `WindowFirstShell`, `ShellThisWeek`, `FurtherAhead`,
   `useFurtherAheadView`; `onLaneEntryIds`, `useLaneEntryIds`, `laneEntryKey`, `laneEntryKeyOf` and `watchedPlacement`'s
   `entryIds` in the heat strip.
2. Keep: lanes, their marks and plans, `jumpFor` and `lane.jump` (they place the watched marks), the warning reconcile,
   and the focus fallback to the heading (a row can still leave: a withdrawn warning, a filter).
3. Correct every comment that describes graduation.
4. Tests: replace the graduation tests with ones pinning the new rule (a lane-carried meteor, supermoon and eclipse stay
   listed, watched or not; the Night sky chip is drawn; the badge counts them). Keep the lane-drawing assertions of any
   test that also asserted `onLaneEntryIds`.
5. Docs: `screen-spec.md` §10 (and any other statement of the rule), `one-screen-plan.md` D5 marked superseded,
   `reference/plan-tab.md`; `landing/guide/further-ahead.html`'s "so it never appears twice" bullet, one minimal factual
   edit under `website-editorial-guide.md`; changelog entry.

## Not in this change

The moon % when the moon is under 25% lit (the panel is silent then); the guide screenshots.

## Amendments after review (2026-12-31)

- **Known limit, not fixed here** (fixed since, by `meteor-morning-after-plan.md`: a meteor shower is listed until its
  best hours end). At the time, the server dropped an entry at UK midnight after its stored date. A meteor peak is stored
  under its evening date, so a shower best before dawn (the Quadrantids: 3 Jan, best 04:00 to dawn on the 4th) left the
  list a few hours before its best hours. That was so before this change. It needs a backend change to the source range
  and the `AlmanacService` filter (not a moved `endDate`, which is part of the entry id), as its own PR.
- **More dead code.** With no filter `listedEntries` is always `events.entries`, so `trimmedAnyOf` and the `chipCountsOf`
  branch go too, with their tests. Served counts already allow for withdrawn warnings.
- **Keep `comingUpEntryIds`** (`jumpFor` needs it) and the owed-focus fallback (unwatching under a filter can still
  remove a row).
- **Watched defaults.** A watched meteor, supermoon or eclipse with a lane now starts open on a phone and can be the
  default detail on desktop. This is the existing rule for a watched row; one test for each layout.
- **Guide copy.** Five places: `this-week.html:58`, `further-ahead.html:42`, `:121`, `:123` and `:125`, and
  `your-places.html:55`, where they say or imply that a date leaves the list for its lane.
- **Badge.** It now counts a new entry that a lane carries.
