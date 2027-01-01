# Plan: choose a few places, and see what changed before you leave

Status: **planned 2026-12-27; P1 (the server), P2 and P3 built**. Pro and Admin only (owner, 2026-12-27). Design: Claude Design hand-off, pictures
in `docs/design/plan-a-shoot/`, which still say "Shortlist". Where a picture and this plan differ, **this plan wins**.
Builds on `forecast-moved-plan.md`; whose card merged in #2725. Example places are invented.

**2026-12-28 (`verdict-words-plan.md` phase 4):** the page and the strip say ratings in words, not stars. What counts as
a change is a change of state or word, a Standout gained or lost included; where this plan says a change of stars, read that.

## 1. What it is

A photographer choosing between a few places for one sunrise or sunset marks them on the card. Before they would leave, the
app opens on one page that says which looks best, what has changed and why, with directions. A slim strip brings it back.
Nothing appears for a reader with no plan.

**Owner decisions (2026-12-27):** the name is **Plan** ("＋ Plan", "✓ Planned", "Tomorrow sunrise plan"); **no extra
forecast run**; in the app, not by message; Pro and Admin only; it opens by itself at a set time.

## 2. What differs from the hand-off, and why

1. **No check job and no stored result.** The hand-off polls every five minutes and keeps a copy of the answer. A check
   that makes no forecast has nothing to add to a read, and a copy can contradict the card. The page reads the latest
   ratings whenever it opens. The set time decides only when it opens by itself. So nothing is "Checked at 05:10": the page
   names the forecast it shows.
2. **The strip is on This week and in the map view.** Every device opens on This week, so a strip on the map alone would be
   missed.
3. **Net change, not the last move.** The page compares now with the rating the evening before, so 4★, 3★, 4★ overnight
   is "no change".
4. **The app's day names** (`eventName`: "Tomorrow sunrise", "Tue 29 sunrise"), its ✕ and its Undo toast, not new ones.
5. **"changed", not "moved"**, and the settled words "after being stood down" and "previously 4★".
6. **The guide's existing "Planning a shoot" page** gets the section. No new page.

In code the prefix is `tripPlan` / `TripPlan`: "Plan" already names the old tab and `plan-tab.md`.

## 3. The server (P1)

**Tables** (one migration; next number from the tree):
- `trip_plan`: `user_id` (FK `app_user`, cascade), `event_date`, `event_type` (SUNRISE or SUNSET), `created_at`,
  `opened_at`, `outcome_done_at`. Unique on user, date, type.
- `trip_plan_place`: `trip_plan_id` (cascade), `location_id` (FK `locations`, cascade), `added_at`. Unique on the pair.

**Rules.** At most **4 places** per plan, enforced under the user row's lock as `UserFavouritesService` does; the fifth is a
409, "Four places maximum. Remove one first." An add is a 400 for a passed event, a date past the plan horizon, a
woodland, bluebell or pure wildlife place, a disabled place, or an event the place is not forecast for; a removal always works. Removing the last place deletes the
plan. When a reader adds a place, their plans more than 7 days past are deleted; no scheduled job.

**Endpoints**, `/api/user/plans`, PRO_USER and ADMIN from a `SecurityConfig` matcher before `/api/**`, Lite 403, `no-store`,
added to `HttpCachingConfigTest.personalDataPathsAreNeverFiltered`:

| Method and path | Does |
|---|---|
| `GET /` | the reader's plans from yesterday on: date, type, place ids in the order added, `openedAt`, `outcomeDoneAt` |
| `PUT /{date}/{type}/places/{locationId}` | add; repeating it changes nothing |
| `DELETE` the same | remove; repeating it changes nothing |
| `GET /{date}/{type}/update` | the page's facts, below |
| `POST /{date}/{type}/opened` | the page has opened by itself; first call wins |
| `POST /{date}/{type}/outcome-done` | "How was it?" is finished with |

**The update** is computed on each read and stores nothing:
- For each place: `state`, `stars`, and its `history` from `ForecastHistoryService`. The current state is the one that service
  already resolves for its last point; expose it, so a place with an empty history still has a state. ⚠️ A place's star is
  always the card's star.
- `before`: the state and star at the baseline, from the history's last point at or before it. The baseline is **22:00 UK the
  evening before** a sunrise (after the evening update) and **09:00 UK the same day** for a sunset. `baselinePassed` is
  false until then, and nothing is compared before it. Null when there is no such point: ⚠️ that means "nothing to compare",
  never "no change".
- `reason`: the history's, only when its move is exactly this change (`before.stars` to `stars`).
- `best`: the ids at the highest star among rated places; more than one is a tie. `bestBefore`: the same at the baseline, and empty when any place is `UNAVAILABLE`.
- For each place, `latestAt` (its newest point) and `fresh` (that point is after a baseline that has passed). The overnight
  run starts 255 minutes before sunrise and the afternoon run 240 before sunset, and either can land late or leave a place
  alone, so freshness is never judged from another place.
- A place that is now disabled or gone comes back as `state: UNAVAILABLE` with its id and name where known; it never fails the
  whole answer. (`ForecastHistoryService.history` throws for one; local H2 has no foreign keys.) Any other failure to read a
  place fails the request, so the page never calls a place gone because of a passing fault.

No Claude call, no weather call, no batch. Logs carry ids only.

**The bodies** (P1 and P2 are built against these; null fields are present). `GET /`, `PUT` and `DELETE` answer the same list:

```
{ "plans": [ { "date", "type": "SUNRISE"|"SUNSET", "locationIds": [], "openedAt": instant|null, "outcomeDoneAt": instant|null } ] }
```

`GET /{date}/{type}/update` (404 when the reader has no such plan); the two `POST`s answer 204:

```
{ "date", "type", "baselineAt": instant, "baselinePassed": bool, "latestForecastAt": instant|null,
  "places": [ { "locationId", "name": string|null, "state": "RATED"|"NOT_RATED"|"STOOD_DOWN"|"UNAVAILABLE",
                "stars": 1-5|null, "tooChangeable": bool, "before": { "state", "stars" }|null, "reason": string|null,
                "latestAt": instant|null, "fresh": bool, "history": { "points", "move", "reason" } } ],
  "best": [ids], "bestBefore": [ids] }
```

## 4. The app (P2 and P3)

**When it opens by itself** (`utils/tripPlanTime.js`, pure): 60 minutes before the earliest leave-by among the places, never
later than 2 hours before the event; with no drive times, 2 hours before. ⚠️ **Not until every available place is `fresh`, or
30 minutes before that leave-by, whichever is first** (with no leave-by: 90 minutes before the event, the same half
hour past the two): a long drive would otherwise open it before the overnight forecast
lands and spend its one opening on old ratings. Shown rounded to 5 minutes as "about". The leave-by, on the page and here,
is `placeGo`'s, with the card's own drive map, `driveFits` and `leaveByParts` (a departure can fall the evening before), so
it cannot differ from the card's. The leave-by is already a licensed client derivation; add this one beside it.

**The button** (P2, `MapPlaceActions`): a 64px square beside the directions button and the same height: "＋" over "Plan", then
"✓" over "Planned". It follows `FavouriteToggle` for pressing, failure, focus and accessible naming, and names the place and
event. Undo toast: "Added to your plan for tomorrow's sunrise." / "Removed from your plan for…" (a later day: "for Tue 29 sunrise"). Hidden for Lite, a past window, a night, High
water, day mode, a travel day, Rewind and an ineligible place. ⚠️ At 320 and at 200% text the directions label must not be
cut; the button may drop under it. The fifth place shows the server's sentence in the toast.

**The strip** (P2, `components/plan/TripPlanStrip.jsx`): one button, at least 48px, two lines and "›", never amber, not
dismissible before the event. On This week it sits above Your places; in the map view, under its header. The nearest event
wins; a second plan is mentioned and the page switches between them. In the map view each of the two lines is one line with
an ellipsis (the whole text stays in the button's name), and on a viewport 600px high or less there is no strip while a
place card is open; This week's strip may wrap. After the opening time the no-change row's line 1 is both its sentences
("No change in ratings overnight. Example Castle still looks best, 4★."), and a time already gone by is never offered
as the time to expect. On a phone the Undo toast sits above the open place card.

| When | Line 1 | Line 2 |
|---|---|---|
| Before it opens | Tomorrow's sunrise plan · 3 places | Opens by itself from about 05:10 |
| After | the page's headline, once read; until then the first row's. With no place fresh, "No new forecast since 21:10 yesterday", never "still" | Today's sunrise plan · latest forecast 04:30 |
| Two plans | the nearest's | "… · and today's sunset" |

A later day reads "Tue 29 sunrise plan". Only today and tomorrow take the possessive.

**The page** (P2, `components/plan/TripPlanPage.jsx`): a full-screen layer on a phone, a centred 560px column on wider
screens, on the shared dialog shell with `back="close"`, taken down by `closeShellLayers`. Top to bottom: event name and ✕;
"Latest forecast 04:30 today" (amended 2027-01-01, owner: a time always names its day; the strip's line drops "today" after "Today's"); warnings through `WarningStrip`, naming the place; the headline; one line per place that changed,
then those that did not; a card per place (name, the map's rating pill, the forecast's history, "Leave by 06:10" or
"Sunrise 08:21", Remove); **one** amber directions button for the best place; plain "Directions to …" for the others; "See
on the map", through `openMap` at that window, showing every place of the plan: its own floor, subject chips, dark sky
and drive tier stand aside in memory and no saved filter is written (as Find does for one place). It reads on opening and again when the app returns to the front. ⚠️ Pills,
headline, best and changes all come from that one answer, never from the map's separately refreshed ratings. It renders
outside the screen column, which is `inert` while the map is open, and joins `shellLayersUp`, so Find, Ask and the list know
it is up.

**A card's history** (`cardHistory`, `utils/tripPlanPageWords.js`): nothing for under two points or none rated. Where
every point is the same star rating, one line and no graph, "Steady at “Maybe” since yesterday." (a 5 reads Standout; the
day is the first point's). The word alone is semibold and coloured by tier as the map's verdict words are (Standout and
Worth it `--color-verdict-5`, Maybe `--color-verdict-4`, Poor the line's ink); the line is dropped, with nothing in its place, once the baseline has passed and the place has
no newer forecast, so it never sits against "No new forecast since". Otherwise the map card's labelled `MovedGraph` under
a "Rating at each forecast" caption (hidden from a screen reader: the graph's name opens with those words). Where the
points do not fit at the reader's text size, the dots and the gaps between them shrink together.

| State | Headline | Amber |
|---|---|---|
| Before it opens by itself | Example Castle looks best so far, 4★. Then: "Check back from about 13:45 on Wed for the latest forecast before you set off." (the day always: today, tomorrow or "on Wed") | none |
| Best unchanged | Example Castle still looks best, 4★. | best |
| Best is different | Example Castle now looks best, 4★. | best |
| Nothing changed, every place fresh | No change in ratings overnight. Example Castle still looks best, 4★. (sunset: No change in ratings since this morning.) | best |
| No place fresh | No new forecast since 21:10 yesterday. Example Castle looked best then, 4★. | best |
| Some places fresh | the row that fits, never "overnight"; each other place's line says "no new forecast since 21:10 yesterday" | best |
| Best had nothing to compare | Example Castle looks best, 4★. | best |
| One place | Example Castle: 3★, previously 4★. / Example Castle: still 4★. No change in rating overnight. | it, if 3★ or more |
| Tie | Example Castle and Example Bay both look best, at 4★. / Three places look best, at 4★. | none |
| Best under 3★ | None of your three looks promising. (two: Neither place looks promising.) Then: "Example Bay is highest rated, at 2★." (a tie names both) | none |
| None rated | None of your three has a rating. (two: Neither place has a rating.) | none |
| Could not load | the shared failure line and Try again; directions still work | none |

Change lines, each opening with the place and how it stands now: "Example Farm shore: 3★, previously 4★. More low cloud
expected on the horizon." · "Example Farm shore: 4★, previously 3★." · "Example Farm shore: stood down. The weather looked
poor. Previously 4★." · "Example Farm shore: not rated. The weather was too changeable." (the reason only with
`tooChangeable`) · "Example Castle: still 4★." (fresh, and the same as `before`) · "Example Bay: now rated 4★." (no star
before) · "Example Bay: 4★. No new forecast since 21:10 yesterday." · "Example Moor is no longer available." (with Remove). The words live in one pure file and reuse
`movedWords.js` for days and times.

⚠️ **P2 left out the two lines that say the page opens by itself, which was not yet true.** P3 must change the strip's
line 2 before opening from "Update from about 05:10" to "Opens by itself from about 05:10", and add "Your plan opens by
itself from about 05:10." under the page's headline. (The page's line has since become "Check back from about 05:10
tomorrow for the latest forecast before you set off.": it read oddly to someone already on the plan. The strip's is
unchanged.)

**Opening by itself** (P3): on the first load, or return to the front, after the opening time and before the event, unless
`openedAt` is set, another dialog is open, the reader is typing, or Rewind is on. Then post `opened`. Once per event, across
devices. Opening it from the strip after that time counts too.

**Marks** (P3): the planned window's cell in the place card's row, and planned places' map labels in that window, carry ✓
with words for a screen reader. No clustering and no colour meaning.

**How was it?** (P3): from 30 minutes after the event, when the rating block appears, until noon (sunrise) or 22:00 (sunset)
the strip asks "How was this morning's sunrise?", with "If you went, rate the place you chose" and "Not now". ⚠️ It never
names a place unless there is only one: naming the highest rated would steer readers to rate somewhere they did not go, and
those ratings are evidence. With one place, pressing opens the map at that past window and place, where
`OutcomeRatingBlock` already is. With more, it opens the page, which after the event asks "Which one did you go to?" with a
button per place that does the same. Rating any planned place, or Not now, posts `outcome-done`. An Undo that recreates a
plan whose page had already opened posts `opened` again.

**Lite:** nothing new on the card or screen, and no request. The existing "Scores and the why" upsell gains "and compare
a few places before heading out".

## 5. Public text (P3)

Read `website-editorial-guide.md` first; add, do not rewrite. The owner had the wording reviewed on 2026-12-27; it is settled below.
- `landing/index.html` Pro list: "Compare a few places for a shoot and see what's changed before you leave" (extend `PRO_MAP`).
- The guide's table: "Plan: compare up to four places for a sunrise or sunset and see what's changed before you leave". The FAQ
  and the Terms: "planning a sunrise or sunset with a choice of places".
- `guide/planning.html`, a new section marked Pro, "Choosing between a few places":

  > Sometimes you've narrowed a sunrise or sunset down to two or three places and want to see how the forecast settles before
  > you choose.
  >
  > Open each place on the map and press ＋ Plan. You can have one plan for each sunrise or sunset, with up to four places, up
  > to three days ahead.
  >
  > A strip on the main screen and on the map shows your plan. Press it at any time to see how your places compare.
  >
  > From about an hour before the earliest time you'd need to leave, the plan opens the next time you open or return to
  > PhotoCast, normally once the latest forecast is in. It only opens by itself once. After that, use the strip.
  >
  > The plan shows which place has the highest star rating, what has changed since the evening before and, when PhotoCast can
  > say, why. For a sunset, it compares with that morning. If places share the highest rating, it says so and leaves the
  > choice to you.
  >
  > Each place has its own directions and, with a home postcode set, the time to leave by.
  >
  > The plan shows the latest available forecast. It doesn't make a new one or send a notification, so open PhotoCast before
  > you set off.
  >
  > Afterwards, the strip asks how it was. If you went, your rating helps me compare the forecast with what the sky did.

- `guide/map.html`: one sentence. Screenshots after the release: `landing-screenshots-to-replace.md`.

Also: `api-endpoints.md`, `roles-and-gating.md`, `map-tab.md`, `plan-tab.md` (layers), `screen-spec.md` (the strip's height
and what it displaces, the 64px button and the page's one amber directions button as exceptions to C4), `architecture-decisions.md`, `database-migrations.md`,
`changelog.d/`.

## 6. Tests

Server: every rule and status in section 3; the cap under two simultaneous adds; Lite and anonymous; another reader's plan is
never visible; account and place deletion (Testcontainers); each place's star equals the history's last point; the baseline
either side of 22:00 and 09:00 and across the clock change; 4, 3, 4 is no change; reason only for the exact change; ties;
none rated; before the baseline; no earlier point; a disabled place; one place fresh and one not.
App: the opening time: short and long drives, no drive, places not yet fresh, the 30-minute fallback, a departure the evening before; each headline, change line and strip state as whole sentences; the button's states,
failure and Undo; no request for Lite or under Rewind; opens once, and not over another dialog or while typing; Back and ✕;
two plans; the page never says anything the pills contradict.
E2E smoke at 390, 320 × 568 and 1280 (⚠️ CI sends a CSP: no injected styles): add two, strip on This week, open, close, map.
Browser: light and dark, 200% text, Pro and Lite.

## 7. Review

One independent review against the code (2026-12-27): opening before the overnight forecast lands, "no change" said without a
forecast or a baseline behind it, a disabled place failing the page, a leave-by that could differ from the card's, pills from
a second source, "How was it?" starting before the rating block exists, and the page's place in the shell. All folded in.

## 8. Phases

- **P1** the server.
- **P2** the button, the strip and the page, opened by hand.
- **P3** opening by itself, the marks, "How was it?", and all public text, so nothing is advertised before it works.

One PR each, in order.
