# The rest line: a weather-aware Best row on a stood-down card

Owner request, 2026-12-20: "Best  nothing to show" is accurate but flat. When there is genuinely nothing worth
going out for, the Best row should say something human that matches the weather, for example "Kettle on" under a
rainy sunrise or "Takeaway night" under a wet sunset. The owner chose the weather-aware version for the first build.

One PR: a backend carrier and a frontend lookup, built together, because the frontend half has nothing to read
without the backend half. Reviewed adversarially (backend carrier, frontend and spec, honesty and voice) before the
build; §9 records what the review changed.

## 1. Where "nothing to show" comes from today

`frontend/src/utils/bestReachLine.js` `unscoredLine(card)`: a card whose pool is empty prints `Best  nothing to show`
(or `nothing in reach` where the reach tier acted). The card already knows why it is blank: `card.blankedReason`
(`windowFirstCards.js` `blankedReasonOf`, a lookup on the served `coverageReason` + `fog`, read from the tier window
first: `scoped ?? scopedRegion ?? win`) is `STOOD_DOWN`, `FOG`, `NOT_ATTEMPTED`, `FAILED`, or null.

A window whose places were rated, even all Poor, has a non-empty pool and prints `Poor 2.0★ Aira Force`. So the empty
Best row with a forecast behind it is the **weather stand-down** (`STOOD_DOWN` or `FOG`). `STOOD_DOWN` is only ever
weather triage: `CoverageReasons` gives it only when triage stand-downs strictly outnumber stability skips (a tie or
a skip majority is `NOT_ATTEMPTED`), and every triage rule the evaluator raises is weather (low cloud on the solar
horizon, precipitation, visibility; `TIDE_MISALIGNED` exists in the enum but is never raised).

The card has no sky for a blanked window: the honesty filter empties the slots, and each slot's served sky
(`BriefingSlot.WeatherConditions.sky()`) goes with them. Hence the backend carrier.

## 2. When the rest line shows

All of these, or the row is unchanged:

1. The pool is empty.
2. `card.blankedReason` is `STOOD_DOWN` or `FOG`.
3. **`reachActed(card)` is false.** When the reach tier acted, the row keeps `nothing in reach`: the near places may be
   stood down while a rated Good place sits beyond the tier, and "nothing in reach" names the control the reader can
   change. (`verdictBeyondReach` needs a non-empty pool, so it does not cover this case.)
4. **The window carries no topic the screen shows, other than `SPRING_TIDE` or `KING_TIDE`.** Hot topics are never
   silenced by a stand-down (CLAUDE.md, the two-question rule): a FOG stand-down can sit under "Cloud inversion" or
   "Valley mist", a WINTRY one under fresh snow, a STORM one under a storm surge, and night topics (aurora, meteors,
   NLC) land on that evening's sunset and the next morning's sunrise. "Second cup" on an inversion morning tells a
   photographer to stay home on the best morning of the season. Read the same scope-filtered topic list the card's
   day header shows (`windowTopics(...)` as `heatStripModel.derivedFor` uses it), so an invisible topic never
   suppresses the line. **Fail closed:** any topic type suppresses except the two day-scoped tide types (they fall on
   both windows of a spring-tide day whatever the alignment, and would otherwise suppress it for days every month),
   so a new topic type suppresses by default.

Otherwise:

| State | Row |
|---|---|
| rest line conditions hold | `Best  <rest line>` (§4) |
| `NOT_ATTEMPTED` ("too far out") | unchanged: `nothing to show` (§8) |
| reach acted | unchanged: `nothing in reach` |
| `FAILED`, null, Lite `picksScoped`, withheld, beyond reach | unchanged |

*Amended 2026-12-22 (`ux-findings-plan.md` F3): the Lite `picksScoped` row above and the paragraph below are
superseded for a reader who holds sub-regions and whose pool is empty. The rest line still does not apply to them.*

**Roles.** No gate. `sky` is weather, not a rating, and SK1 already serves it to Lite unstripped. A Pro reader and an
unshaped Lite reader see the line; a sub-region-shaped Lite reader returns early in `picksScopedLine`. With an empty
pool it draws no Best row when no sub-region is chosen, when the away origin's region holds none of their picks, or
when a woodland place of theirs that the sky window dropped is rated. Otherwise (F3) it says `some places stood down` or
`stood down by the weather` where their places stood down, else `Nothing rated in your sub-regions`.

## 3. Backend: a `sky` on the blanked region, the window and the reach window

1. **`BriefingRegion`** gains a last component `@JsonInclude(NON_NULL) SkyCondition sky`, set **only** by
   `BriefingHonestyFilter.fullRewrite` and **only** when `reason == STOOD_DOWN` (fog or not); every other reason writes
   `null`. Compute it inside `fullRewrite` from `r.slots()` filtered by `BriefingSlot::couldCarryRating` (both call
   sites already pass a region whose slots are the ones the reason was folded over; `blankedForReach` passes the
   re-rolled in-reach region), so the signature does not change.
2. **The pick:** a new static `SkyCondition.commonOf(List<BriefingSlot>)`: the most common non-null
   `slot.weather().sky()` (guard a null `weather()`), ties to the earlier `SkyCondition` declaration (wet before dry;
   among dry skies HIGH_CLOUD, CLEAR, … OVERCAST, which is also the client `commonSky`'s rule). Null when no slot has
   a sky. Within one region it is the server twin of `commonSky`; the window's sky is the **top blanked region's**,
   exactly as the window's `coverageReason` and `fog` already are.
3. **Withers.** This codebase turns the previous canonical arity into a convenience constructor, so positional withers
   would still compile and silently drop `sky`, and several run on blanked regions and windows *after* the filter
   (`ServedBriefingAssembler` `withMeanRatingDelta`/`withSlots`, `LitePickShaper`, `BriefingRoleShaper`, the warning,
   tide and tide-facts window withers). **Every wither on `BriefingRegion` and `BriefingWindow` must carry `sky`**,
   and `BriefingWindow.withCoverage` takes it (or a sibling wither sets it). Extend
   `backend/src/test/java/com/gregochr/goldenhour/model/UnscoredReasonFieldsTest.java`, which already asserts that
   every wither carries `fog`, to assert the same for `sky` on both records.
4. **`BriefingWindow`** gains a last component `@JsonInclude(NON_NULL) SkyCondition sky`. `PlanWindowProjector.draft`
   sets it exactly as it sets `fog` (`top != null && isBlanked(top.region()) ? top.region().sky() : null`), through
   `Draft` to the window. `reproject` goes through the same `draft`.
5. **The reach path.** `ReachWindowBody` builds `model/ReachVerdictResponse.Window`; that record gains its own
   `@JsonInclude(NON_NULL) SkyCondition sky`, with a `blankedSky(region)` beside `blankedFog` and the extra
   `assemble(...)` parameter (8 construction sites across main and test).
6. **`BriefingVersion`** is the `/reach-verdicts` content hash, not the HTTP ETag (`/api/briefing`'s ETag is the
   response body's, so `sky` changes it already). It deliberately leaves weather out today, but the reach path's
   `sky` comes from in-reach slot weather, so hash each slot's `weather().sky()` (beside the per-slot fields it already
   folds) as well as `region.sky()` beside `fog`. Update the class's rationale comment to say why.
7. **Caching.** The filter runs at serve time (`ServedBriefingAssembler`), the cache holds the pre-filter snapshot,
   and `WeatherConditions.sky()` is derived from stored figures, so briefings cached before this change serve a sky
   with no rebuild. No cache round-trip test is needed; the NON_NULL serialisation test goes in
   `UnscoredReasonFieldsTest`.
8. No personal data, no migration, no prompt, user message or schema change (no Sky Eval gate).

## 4. Frontend: the lookup

1. **The card carries `blankedSky`.** In `windowFirstCards.js`, read the served `sky` from the same source
   `blankedReasonOf` reads (tier window first) and put it on the descriptor as `blankedSky` (null unless the reason is
   `STOOD_DOWN`/`FOG`). ⚠️ The Best row reads the **strip card** (`windowFirstStrip.js`), which copies fields by name:
   fold `blankedSky` there too, nulled when `away` as `blankedReason` is, and add it to the card PropTypes shape in
   `components/WindowFirstHeatStrip.jsx`.
2. **New `frontend/src/utils/restLine.js`**, pure, frozen exports:
   - `REST_SKY_GROUP`: every `SKY_ORDER` name to a group: THUNDER→STORM; SNOW, SLEET→WINTRY; RAIN, SHOWERS,
     DRIZZLE→WET; FOG, MIST→MURK; HIGH_CLOUD, PARTLY_CLOUDY, CLOUDY, OVERCAST→GREY; CLEAR, MOSTLY_CLEAR→CLEAR.
   - **A `FOG` reason always uses MURK**, whatever the common sky (the note says "fog"; a GREY line under it would
     disagree).
   - `REST_LINES`: `{ [group | 'ANY']: { SUNRISE: string[], SUNSET: string[] } }` (§5). `ANY` when there is no sky.
   - `REST_TOPIC_EXEMPT = ['SPRING_TIDE', 'KING_TIDE']`.
   - `restLineFor(card)`: the line, chosen as `list[hash(card.date + '|' + card.targetType) % list.length]` with a
     small stable string hash (no `Math.random`, no clock read): the same card shows the same line on every reload
     and every device.
3. **`bestReachLine.js` `unscoredLine`**: when §2's conditions hold, `value` is `restLineFor(card)`, `label` `Best`,
   `muted: true`, `title` the plain meaning `Stood down by the weather` (`Stood down for fog` for FOG), and `spoken`
   `best, <line>` (the visible label's word first, WCAG 2.5.3; the card's sentence already carries the note's
   "Too unsettled to forecast" / "Fog forecast", so the spoken form does not repeat it). The topic test needs the
   card's visible topics: pass them in rather than reading them inside `bestReachLine` if that is cleaner; the early
   returns in `bestReachLine` keep their order.
4. **Width.** `.wf-hc-best` wraps (`text-wrap: pretty`), it does not truncate, and the phone's value column is about
   70–88 px at 320 px. **Every line is at most 16 characters** (the length of `nothing to show` plus one), a test
   enforces it, so the row stays one line and screen-spec §4's measured heights hold. Check in the browser at 320,
   390 and desktop; if any line wraps at 320, shorten it.
5. **Licensing.** Add `restLineFor` and its topic test to the licensed client list in
   `docs/engineering/reference/architecture-decisions.md` ("Backend-heavy"), beside `commonSky`/`showsClearLine`: a
   copy lookup keyed by a served sky, a served reason, served topics and the card's own date. It decides no rating,
   verdict, pick or ranking.

## 5. The lines (≤ 16 characters; the owner edits freely, the tests pin the shape)

British, dry, short. Never tell a photographer not to photograph (a stand-down is about colour at the event, and
woodland, waterfalls and bluebells suit a grey day), never promise good light, never mock the reader.
⚠️ CLEAR under a stand-down is real (triage reads low cloud on the solar horizon ~110 km out; `SkyCondition` reads the
place itself), so CLEAR lines must say nothing about the sun or the light.

| Group | Sunrise | Sunset |
|---|---|---|
| WET | Kettle on · Back to sleep · Lie in · Toast and radio · Snooze, no guilt | Takeaway night · Sofa and a film · Soup night · Dry the kit bag · Edit your shots |
| STORM | Stay put · Hear it from bed · Stay dry indoors | Order in · Stay in tonight |
| WINTRY | Porridge first · Duvet day · Thermals, toast | Hot chocolate · Stew night · Feet up |
| MURK | Second cup · Slow breakfast | Early night · Book and a brew · Back up photos |
| GREY | Snooze till nine · Proper breakfast · Slow start | Clean filters · Charge batteries · Edit your shots · Telly night |
| CLEAR | Scout a new spot · Slow breakfast | Plan a trip · Clean filters |
| ANY (no sky) | Lie in · Coffee instead | Night off · Telly and a brew |

## 6. Tests

Backend (`docs/engineering/test-improvement-standards.md`; pin every stub argument, no bare `any()`):
- `SkyCondition.commonOf`: majority, tie to the earlier declaration, nulls ignored, null `weather()` ignored, empty →
  null.
- `BriefingHonestyFilterTest`: a `STOOD_DOWN` region (fog and not) gets the common sky of its scoreable slots; canopy
  slots do not vote; `NOT_ATTEMPTED`, `FAILED`, `UNKNOWN`, `AWAY` get `null`; `blankedForReach` sets it from the
  re-rolled slots.
- `UnscoredReasonFieldsTest`: every wither on both records carries `sky`; NON_NULL serialisation.
- `PlanWindowProjectorTest`: the window's `sky` is the top blanked region's; `null` when the top region has slots.
- `ReachWindowBody` / `ReachVerdictResponse.Window`: `sky` carried. `BriefingVersion`: a slot sky change changes the
  hash.

Frontend (`docs/engineering/frontend-test-standards.md`):
- `restLine.test.js`: every `SKY_ORDER` name has a group; every group and `ANY` has a non-empty list for both events;
  every line ≤ 16 characters; the same card gives the same line; null sky → `ANY`; FOG reason → MURK whatever the sky.
- `bestReachLine.test.js`: STOOD_DOWN and FOG give the line; with reach acted → `nothing in reach`; with an
  INVERSION (and an AURORA) topic → `nothing to show`; with only a SPRING_TIDE topic → the line; NOT_ATTEMPTED,
  FAILED, null reason → unchanged; the title and spoken forms.
- Through the strip fold: `blankedSky` survives `windowFirstStrip.js` and is null when away; the label-in-name test
  (`WindowFirstHeatStripLabelInName.test.jsx`) still passes with the mixed-case line.

## 7. Docs in the same PR

- `docs/engineering/screen-spec.md`: amend the card's Best line rule with §2.
- `docs/engineering/reference/plan-tab.md`: one paragraph on the rest line, pointing here.
- `docs/engineering/reference/architecture-decisions.md`: §4 item 5.
- The guide (screen-spec §8 requires it when what a reader sees changes): one sentence in
  `landing/guide/this-week.html` where it describes the Best line. Read `docs/engineering/website-editorial-guide.md`
  first; add, do not rewrite.
- `changelog.d/20261220-weather-aware-best-line.md`: `### Added — a stood-down card's Best row now suggests what to do instead, by the weather`.

## 8. Out of scope

- `NOT_ATTEMPTED` ("too far out") cards keep `nothing to show`. A "check back later" line was considered and dropped:
  `NOT_ATTEMPTED` also covers T+0 to T+3 windows where stability skips outnumber triage, where "check back" is
  nonsense, and the client may not derive the horizon. Telling the reader *when* a window will be rated needs a
  served field; a follow-up if the owner wants it.
- Wind (`SkyCondition` has none). The map view's and location sheet's empty lines (the map header calls
  `bestReachLine` only with a served best or a withheld pick, so it never shows the line).

**Superseded in part (2026-12-21):** `changeable-plan.md` splits the T+2/T+3 case out of `NOT_ATTEMPTED`: it reads `undecided` and its empty-pool Best row reads `wait and see`. Beyond the horizon `nothing to show` stands.

## 9. What the review changed

Reach-acted cards keep "nothing in reach"; any visible topic but a tide suppresses the line; withers and the reach
DTO named; the cache claim removed (the filter runs at serve time); `BriefingVersion` described correctly and made to
hash slot skies; the strip fold named; 16-character cap (the row wraps, it does not truncate); FOG → MURK; CLEAR lines
silent about the sun; "leave the camera" lines dropped; the NOT_ATTEMPTED line dropped; the guide sentence added.
