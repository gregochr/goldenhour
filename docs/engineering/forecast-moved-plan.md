# How a forecast has moved, on the place card (plan)

Status: **both phases built 2026-12-27** (P1 the endpoint, P2 the card and the public text). Pro and Admin only (owner, 2026-12-27). Design: Claude Design hand-off, pictures
in `docs/design/forecast-moved/`. Where a picture and this plan differ, **this plan wins**. Shortlists and the timed check
(part B) are a later, separate series: ignore the "+ Shortlist" square in the pictures. Example places are invented.

## 1. The question it answers

A sunrise sat at 4★ for days, was still 4★ in the night, and was 3★ by morning. The card showed only the 3★. It must
answer: has this forecast been steady, or did it just change? A one-star change is usually the rating wobbling, not the
weather (`sunrise-rerating-cuts-plan.md`: about half of overnight re-ratings were unchanged and about 4% moved two stars or
more), so it must never look alarming.

## 2. What differs from the hand-off, and why

1. **One request, no new fields on the shared payloads.** The hand-off adds `movedFrom` / `movedAt` to the scores payload
   for every place. Instead the card asks for its own history when it opens, and the first view reads the same answer. No
   whole-roster query on every serve, nothing to strip for Lite, and the line and the graph cannot disagree.
2. **The first-view line loses "was":** `4★ until last night · medium confidence`. In the hand-off's own picture the
   longer wording wraps onto a second line, which makes the card taller. If the line would still take more lines than the
   one it replaces, the confidence gives way.
3. **A stability skip is a gap.** The hand-off says a skipped forecast leaves the rating standing. That is true of
   `SKIPPED_NO_REFRESH_NEEDED` only. `SKIPPED_STABILITY` **retracts** the rating, so it is the "not rated" gap.
4. **Woodland and bluebell places get no history** in this version. Their star is combined from two results and no table
   keeps the combined value (`AsOfEventResolver`), so an old point would be a number the reader never saw.
5. **Fewer reasons.** Only low cloud on the horizon, up or down, and only when it agrees with the direction of the move.
   High cloud can help or hurt, and "clears earlier" is not stored.
6. **The reader's own rating** is not in the response. The card already holds it (`ratings`), and personal data stays on its
   own paths.
7. **"last night", never "overnight"**: one set of day words everywhere.
8. No `DECISIONS.md` exists: the decision goes in `reference/architecture-decisions.md`.

## 3. Backend

`GET /api/forecast/history?locationId=&date=&type=SUNRISE|SUNSET`. **PRO_USER and ADMIN; Lite 403**, enforced in the
security chain as Ask's is. 400 for another type or a bad date, 404 for an unknown place. Read only: it never causes a
forecast. Not in `HttpCachingConfig`'s list; `Cache-Control: no-store` as for other uncached reads.

Body: `{ points: [{at, state, stars, tooChangeable}], move, reason }`, oldest first, from at most four days before the event.

- **RATED**: a `forecast_evaluation` row with a rating; `at` is `scored_at`. A row with no `scored_at` is not a point.
- **STOOD_DOWN**: a row with a triage reason and no rating; `at` is `scored_at`.
- **NOT_RATED**: a `forecast_run_disposition` of `SKIPPED_STABILITY`; `at` is `created_at`. No other disposition is a point.
- Ordered by `at`. Points after the event are dropped (a late batch is not what the reader saw).
- A late result never spoke for the slot. Drop row R only when something newer was **already recorded** when R was scored:
  a row with something to say where `forecast_run_at > R.forecast_run_at` and `scored_at <= R.scored_at`, or a stability
  skip where `R.forecast_run_at < created_at <= R.scored_at`. PENDING and ABANDONED rows never count.
- **Leading NOT_RATED points are dropped.** The nightly policy records a stability skip for every slot at T+4 and beyond,
  whatever the weather, so most histories would otherwise open with a gap that means "too far ahead".
- Each NOT_RATED point carries `tooChangeable`, true only for a skip at two or three days ahead (`daysAhead`).

**The move, defined once.** Take the last run of equal stars. The move is from the last RATED point before that run to the
first point of it, and happened at that first point's `at`. The first-view line, its 24 hours, the sentence and the reason
all use this. (Comparing only the last two points would lose a move as soon as the same star was rated again.) Serve it as
`move: {from, to, at, acrossGap}` or null, so the client derives nothing.
- **At most 12 points**: thin only the middle of a run of equal points; keep each run's first and last.

**⚠️ Invariant: the last point is what the card shows.** Resolve the current state through `EvaluationViewService.forLocation(id, date, type)`
(it handles a place with no region and uses the map's own merge), or `AsOfEventResolver` for a passed slot; never a second
precedence rule. If the last stored point disagrees, append the served state at its own instant (for a result won by a
row, that row's `scored_at`). If there is no honest instant, return no points.

**`reason`**: from the two rows either side of the move, when no gap lies between them: `solarLow` (the low cloud toward the sun) rose
by 20 points or more and the star fell: "more low cloud expected on the horizon"; fell by 20 or more and the star rose:
"less low cloud expected on the horizon". Otherwise null. 20 points is the size `SolarCloudTrend` already treats as real.
Never read from Claude's text.

No migration. The queries use existing indexes (V128's `forecast_evaluation` slot index, V160's disposition slot index).

As built (P1): where the served state is older than a disagreeing stored point, that point was never shown and is dropped
before the served state is added. Where more than 12 changes exist, the oldest points are dropped to hold 12.

## 4. Frontend

**Fetching.** `hooks/useForecastHistory.js`: one read per place and window when a card opens, for Pro and Admin, on a
sunrise or sunset, for a place that is neither a wildlife hide nor woodland or bluebell. Held across window steps. Never for
Lite, a night, High water, day mode, a travel day (the card says "Forecast not run") or under Rewind.
⚠️ The pill's star comes from the map's own ratings, refreshed separately, so a forecast landing while a card is open could
put a 3★ pill beside "Steady at 4★". Draw the line and the block only while the last point equals the card's verdict; when
they differ, read once more, and draw nothing if they still do. A failure in the first view is silent; the full view says so.

**Day words** (`utils/movedWords.js`, pure, UK civil calendar, `appNow()`): today 06:00 to 11:59 "this morning"; 12:00 to
17:59 "this afternoon"; from 18:00 "this evening"; 18:00 yesterday to 05:59 today "last night"; earlier yesterday
"yesterday"; before that the short weekday, "Thu" (`screen-spec.md` §3, Day names).

**First view** (`PlaceVerdict`, `verdictWhen`). When there is a `move`, no gap lies across it, the last point is RATED, the
change is under 24 hours old and the window is not past, "sunrise Tue 08:21" gives way to
"4★ until last night". Same element, size and colour; no arrow. Up reads like down. Where the new words would
be cut, the window's name stays. The window's name stays for a screen
reader (`sr-only`). ⚠️ The verdict block never gets taller, at 390 and 320, before or after the answer arrives.

**Full view: "How it's changed"** (`place/PlaceMoved.jsx`), after `PlaceReason`, before `PlaceScores`: a rule above, title
13/700 `ink-2`, a sentence 15/600 `ink`, the graph, then "What changed: …" 13 `ink-2` when there is a reason.

| Case | Sentence |
|---|---|
| Steady | Steady at 4★ since Thu. |
| One star | 3★ now, 4★ before. A one-star change is common. |
| Two or more | Down from 4★ to 1★ last night. / Up from 2★ to 4★ on Sat. |
| Changed over 24 hours ago | 3★ since Fri, previously 4★. |
| One forecast | First forecast for this sunrise, made at 21:10 today. Nothing to compare yet. (no graph) |
| Last not rated | Not rated at 02:00 today: the weather was too changeable. 4★ before that. (the reason only when `tooChangeable`) |
| Last stood down | Stood down at 02:00 today: the weather looked poor. 4★ before that. (the last sentence only when there was a star) |
| First star after a gap | Rated 3★ last night, after being stood down. / Rated 3★ last night, after a period without a rating. |
| Same star since a gap (live window) | Rated 3★ last night, after being stood down. Previously 4★. / Rated 3★ last night, after a period without a rating. Previously 4★. (also when it was the same star; replaces the steady and move sentences, and no "What changed:") |
| Past | The final forecast was 3★, previously 4★. (plus "You gave it 4★." when they did) / The final forecast was 3★. (no move) |
| No points | the block is not drawn |

*Amended 2027-01-01 (owner):* a clock time in these sentences always names its day on the UK civil calendar: "05:10 today",
"21:13 yesterday", older "02:00 on Sat" (`stampWords`). A bare time was read as today's when it was yesterday evening's.

Loading, failure and Try again follow `PlaceAccessNote`, focus included.

**The graph** (`place/MovedGraph.jsx`): plain SVG, theme tokens, no library, no hover, no animation, no colour meaning.
Rows 5★ to 1★, 12px apart; time runs left to right in proportion; 8px dots, the last 12px and labelled "now"; 2px steps
that hold the old star until the next point. Steps never cross a gap. Gaps sit on a lane under 1★: a ring for not rated, a
dash for stood down, with a key only when one shows ("○ not rated  – stood down"). Weekday labels under midnight lines. A
past window has a dotted line at the event and ◆ for the reader's own rating, and no "now". Points that would touch are
nudged apart in order; where they cannot all fit, dots and gaps shrink together. `role="img"` with every point in words. Text never overlaps at 200%.

**Lite:** no block, no request. The existing "Scores and the why" upsell gains the words in §5.

## 5. Saying so in public, and in the Pro lists

Read `website-editorial-guide.md` first. Add; do not rewrite what is there. The words below are proposals.

| Where | Addition |
|---|---|
| `landing/index.html`, Pro list | See how a forecast has changed as the day gets closer |
| `landing/guide/index.html#lite-pro` table | How a forecast has changed: each earlier rating for a sunrise or sunset, on a small graph (Lite —, Pro ✓) |
| `landing/faq.html`, "difference between Lite and Pro" | "how each forecast has changed" added to its list |
| `landing/terms.html` §4, Pro list | the same few words |
| `landing/guide/reading-the-forecast.html` | new section after Confidence, "When a forecast changes", with the Pro tag: the line on the card, the graph and its two gap marks, and that a one-star change is common |
| the same page's contents list | an entry for the section |
| `landing/guide/map.html`, place panel | one sentence and the Pro line |
| `ProUpsell.jsx` scores body | "…and how the forecast has changed." |
| `reference/roles-and-gating.md` | the Pro split and the 403 |

Screenshots are taken from production after the release: list them in `landing-screenshots-to-replace.md`. No public text
says how often forecasts change or how accurate they are.

Also: `api-endpoints.md`, `map-tab.md`, `screen-spec.md` §6.4, `ratings-stores.md` (the new reader), `architecture-decisions.md`,
`changelog.d/`.

## 6. Tests and checks

Backend: each state; up and down; a no-refresh skip leaves no gap; a stability skip does; a late batch; PENDING ignored;
after-event rows dropped; thinning keeps every change; the invariant, live and past, including a served rating with no row;
canopy place; reason fires, wrong direction, missing inputs; Lite 403, Pro and Admin 200;
4★ 3★ 3★ still a move; leading gaps dropped; a late row beside a normal one.
Frontend: every day-word boundary; the line's presence and absence; every sentence; graph positions follow time; steps break
at gaps; the accessible name; crowding; loading, failure, retry focus; one request per place and window, none for Lite or a travel day;
the pill and the last point disagreeing. `landingPricing.test.js` maps every Pro bullet to a table row: extend `PRO_MAP`.
`ProUpsell.test.jsx` and `PlanSearch.test.jsx` read the upsell's words.
E2E smoke at 390, 320 × 568 and 1280 with a seeded one-star move and a gap: line count unchanged, no sideways overflow.
Browser: light and dark, 200% text, panel stacked over Ask, past window.

## 7. Review

One independent review against the code (2026-12-27). It corrected the late-result rule, the meaning of a skip far ahead, what
counts as the move, the pill disagreeing with the history, travel days, and a pricing test. All folded in above.

## 8. Phases

Two PRs: **P1** the endpoint; **P2** the card, the public text and the Pro lists together, so nothing is advertised before it
exists.
