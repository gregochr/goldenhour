# "Too far out" is really "undecided": word the stability skip as what it is

Owner request, 2026-12-21, following the rest line (`rest-line-plan.md`, #2314): the This week cards that read
`too far out` and `Best  nothing to show` should say something truer and more useful.

## 1. What the card says and why it is wrong

`CoverageReason.NOT_ATTEMPTED` ("Gate 4 never scores this window") covers two different things
(`CoverageReasons.of`):

1. **Beyond the horizon:** `daysAhead >= NEVER_SCORED_FROM_DAYS_AHEAD` (4). Never rated, whatever the weather.
2. **A changeable pattern:** T+0 to T+3, where stability skips (`SKIPPED_STABILITY`, Gate 4's "unsettled pattern")
   are at least as common as triage stand-downs among the region's slots. The window is in range; the models keep
   changing their minds, so the run waits.

The card words both as `too far out` (`windowFirstCards.js` `BLANKED_REASON_WORDS.NOT_ATTEMPTED`), and the served
label is `Not scored at this range` (`BriefingHonestyFilter.NOT_ATTEMPTED_LABEL`).

**This week renders only `[today, today + 3]`** (`PlanRenderLimits.withinHorizon`), so case 1 never reaches a This
week card. Every `too far out` a reader has seen on This week was case 2, which is why the owner's screenshot shows
Wednesday's sunrise rated 4.5★ beside a Wednesday sunset that is "too far out". The public FAQ already explains case
2 correctly ("rated when the weather is settled enough for a rating to mean something").

## 2. The change

A companion flag, exactly as `fog` qualifies `STOOD_DOWN`: **no new enum value.** `CoverageReason` reaches Ask
(`AskSnapshotBuilder.toRegion`, `PlaceMatching.statusReason`, `AskSnapshot`), and a new value would change Ask's
input; a flag leaves Ask untouched.

### Backend

1. **`BriefingRegion`** gains a last component `@JsonInclude(NON_NULL) Boolean changeable`, set only by
   `BriefingHonestyFilter.fullRewrite`: `TRUE` when `reason == NOT_ATTEMPTED && 2 <= daysAhead <
   CoverageReasons.NEVER_SCORED_FROM_DAYS_AHEAD`, else `null`. **Not below T+2:** the nightly policy never
   stability-skips T+0/T+1, so a NOT_ATTEMPTED there is a stale T+2 record left by a run that wrote nothing
   (`ForecastRunDispositionRepository` has no time bound; `BriefingHonestyFilterTest` builds it at T+0); it keeps
   the plain wording. `fullRewrite` needs `daysAhead`: both call sites
   already have it (the served filter computes it for `CoverageReasons.of`; `blankedForReach` takes it), so pass it
   in.
2. **Wording.** A changeable region is worded with its own label, summary and gloss detail, keeping
   `DisplayVerdict.AWAITING` (it makes no claim about the weather being bad):
   - label `Forecast still changing`
   - label: `Undecided, not rated yet` (the card's spoken words, identical; §5)
   - summary `Not rated yet — the weather pattern is too changeable this far ahead`
   - gloss detail `The weather pattern is too changeable to rate this far ahead. PhotoCast looks again with every
     run, and always the day before.` (Gate 4 is `ForecastStabilityClassifier`: pressure tendency, precipitation
     probability, weather codes and gust variance from one feed. It never compares models, so never say "models
     disagree". The nightly policy always looks at T+1, but triage can still stand it down: "looks", never "rates".)
   The beyond-horizon wording (`Not scored at this range` …) is unchanged; drop the clause about the pattern from
   its gloss detail (`only made when the weather pattern is stable enough, and`), which now belongs to the
   changeable wording.
3. **`BriefingWindow`** gains `@JsonInclude(NON_NULL) Boolean changeable`, set in `PlanWindowProjector.draft` exactly
   as `fog` is (from the top region when it is blanked), through `Draft`.
4. **Withers.** Every wither on `BriefingRegion` and `BriefingWindow` carries `changeable` (as #2314 did for `sky`):
   extend `UnscoredReasonFieldsTest` and `RecordWitherPreservationTest`, add it to the kept lists in
   `ReviewedTypes`, `LitePickShaperTest` and `BriefingRoleShaperTest`, and extend `withCoverage` (or add a sibling).
5. **The reach path.** `ReachVerdictResponse.Window` gains `changeable`. `ReachWindowBody`: a blanked in-ring region
   carries its own `changeable` beside `fog`/`sky`. In `uniformDateLevelReason`, `NOT_ATTEMPTED` was treated as a
   date-level fact. ⚠️ **Keep that** (owner decision D1, `unscored-reason-card-plan.md`, the "Sat sunrise" fix,
   pinned by `ReachVerdictServiceTest.satSunriseShapeCarriesTheUniformReason`): a reason is carried only when no
   region was out of reach and every dropped region shares it, so every region of the window, those inside the ring
   included, is changeable, and saying so is true. Track "every dropped region was changeable" beside
   `blankedReasons`, return `NOT_ATTEMPTED` as today, and set the reach `Window.changeable` TRUE when it held. Give
   `ReachVerdictServiceTest`'s `servedBlanked` fixture a `changeable` argument. Update the comments here and in
   `PlanWindowProjector.blankedReasonPriority` ("date-level" is now true only beyond the horizon).
6. **`BriefingVersion`**: fold `changeable` beside `fog` (redundant with the reason and `today`, harmless; every
   hash changes once at deploy).
6a. **Constructors:** the #2314 pattern: each record keeps a delegating "one fewer component" constructor that
   defaults `changeable` to null, so the ~200 call sites do not change.
7. No persistence (serve path only, like `coverageReason`), no migration, no prompt, user message or schema change,
   no Ask change.

### Frontend

1. `windowFirstCards.js` `blankedReasonFrom`: `NOT_ATTEMPTED` with `source.changeable === true` → `'CHANGEABLE'`.
   `BLANKED_REASON_WORDS.CHANGEABLE = { visible: 'undecided', spoken: 'Undecided, not rated yet' }` (§5).
   The spoken form contains the visible word, so `heatCardView`'s label-in-name echo does not fire. It equals the
   served label. Update the JSDoc return types (`windowFirstCards.js` ~406, ~495), the `heatCardView.js` comment
   naming the echoed words, the stale "9 characters" width comment (~386), and the `index.css` note-width comment
   with a re-measure of the new word (`too far out` measured 47.6 px of a 70.3 px column at 320).
2. PropTypes `oneOf` in `WindowFirstHeatStrip.jsx` (and any other `blankedReason` shape) gains `'CHANGEABLE'`.
   Check every `blankedReason` consumer (`heatCardView.js`, `skyCondition.js`, `restLine.js`, `bestReachLine.js`,
   `HeatVerdictRow.jsx`, `HeatCardBody.jsx`, `windowFirstStrip.js`) for a `NOT_ATTEMPTED` comparison that should
   also cover `CHANGEABLE`.
3. **Best row** (`bestReachLine.js` `unscoredLine`): an empty pool with `blankedReason === 'CHANGEABLE'` reads
   `Best  wait and see` (§5; title `Rated once the pattern settles`, spoken `best, wait and see`). Where the reach
   tier acted, `nothing in reach` stays, as for the rest line. `NOT_ATTEMPTED` (beyond the horizon) keeps
   `nothing to show`.
4. Width: the note word is at most 11 characters in the note slot that already holds `too far out` (11); `still settling`
   (14) is shorter than `nothing to show` (15). No height change.

### Docs

- `docs/engineering/screen-spec.md`: the reason note's words and the Best row (amend the rest-line row).
- `docs/engineering/reference/plan-tab.md`: ~25 (the reason notes), ~326 and ~383 (NOT_ATTEMPTED wording).
- `docs/engineering/rest-line-plan.md` §8: add one line that this plan supersedes it on the T+2/T+3 case.
- `docs/engineering/unscored-reason-card-plan.md` is history; leave it, but add a one-line pointer here if it lists
  the words.
- The guide: `landing/guide/this-week.html` ~69 gains "or a short note saying why a card isn't rated yet" after the
  verdicts, and the Best-row clause ~71 gains the new line (read `docs/engineering/website-editorial-guide.md`; add,
  don't rewrite). The FAQ is already right.
- `changelog.d/20261221-changeable-not-too-far.md`: `### Fixed — a This week card waiting for the weather to settle says "undecided", not "too far out"`.

## 3. Tests

Also update the tests that pin today's words: `BriefingHonestyFilterTest` ~780 (T+0 stays plain, by the T+2 floor;
check it still passes) and ~384 (T+4, unchanged); `BlankedForReachTest` ~81-95 and ~171 (T+3 → the changeable
wording); `ServedBriefingAssemblerTest` ~403 (its `T_PLUS_4` is `D.plusDays(1)`: read the clock first);
`windowFirstCardsSteps.test.js` ~490 (`BLANKED_REASON_WORDS` `toStrictEqual`); `heatCardView.test.js` ~246 (keep the
NOT_ATTEMPTED echo, add CHANGEABLE with none); `WindowFirstHeatStrip.test.jsx` ~3299, ~3320 (`it.each` rows) and a
CHANGEABLE copy of ~3349 (the stood-places clause must not say "not rated yet" twice); `windowFirstCards.test.js`
~1126 (`changeable` on NOT_ATTEMPTED → CHANGEABLE; on STOOD_DOWN → still STOOD_DOWN);
`WindowFirstHeatStripLabelInName.test.jsx` `VARIANTS` gains a CHANGEABLE note card and a CHANGEABLE empty-pool card.


Backend (pin every stub argument; no bare `any()`, no `argThat(x -> true)`):
- `BriefingHonestyFilterTest`: NOT_ATTEMPTED at T+2 and T+3 → `changeable` TRUE with the changeable wording; at T+4
  → null with the range wording; other reasons → null.
- `BlankedForReachTest`: the same through `blankedForReach`.
- `PlanWindowProjectorTest`: the window carries the top blanked region's `changeable`.
- `ReachWindowBodyTest`: in-ring changeable carried; a dropped all-changeable set gives no date-level reason; a
  dropped beyond-horizon set still does.
- Wither, NON_NULL and `BriefingVersion` tests as for `sky`.

Frontend: `blankedReasonFrom` (changeable → CHANGEABLE; plain → NOT_ATTEMPTED), the note and its spoken form, the
Best row (`still settling`; reach acted → `nothing in reach`; NOT_ATTEMPTED → `nothing to show`), the strip fold,
label-in-name.

## 5. The words (owner decision)

| Owner | Note (where `too far out` is) | Spoken / served label | Best row |
|---|---|---|---|
| chosen 2026-12-21 | `undecided` | `Undecided, not rated yet` | `wait and see` |

## 4. Out of scope

- A "rated from Thu" line for beyond-horizon windows: none reaches This week. If another surface shows T+4 windows
  and wants it, that is its own change.
- Ask's wording of an unrated region (`PlaceMatching`: "not scored"), which stays true.
