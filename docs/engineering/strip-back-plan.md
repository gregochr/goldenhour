# Strip back the one screen (SB1–SB3)

Owner handoff `design_handoff_strip_back` (2026-12-02), on top of FT1 (#2047, merged): "We've built some really cool
stuff, and I'm also trying to strip it right back." The reference mock drops the page at 1180 px from 2,581 to about
1,650 px with the same content.

**Rule for every cut:** information moves one level down (a `?`, an opened row, or the map view a card opens). It is
never lost. No feature flags. Delete what is replaced, with its CSS, tests and guide text.

Phases, one PR each: **SB1+SB2** (cards and header, together), then **SB3** (Further ahead). Each PR attaches desktop
(1280) and phone (390) before/after screenshots and reports the page height at both widths.

Reviewed adversarially on 2026-12-02 with four lenses (nothing lost; a11y names, controls and phone layout; Lite/Pro
gating; Ask fields and deletion safety). Their findings are folded in below.

## Owner decisions this plan supersedes

The handoff is the owner's instruction of 2026-12-02 and overrides these records. Each is annotated in place
("Superseded 2026-12-02, strip-back-plan.md") in the PR that removes the code:

| Earlier record | What changes |
|---|---|
| `reach-scoped-card-plan.md` D6, "the scope is always said" | The card no longer prints or speaks `within 45m`. The lens bar shows the tier; the map view keeps it (window pill, header best fact). Find rows keep their own `within 45m` (a separate surface). |
| `spread-row-plan.md` / plan-matrix A27 (the gate and `N/M rated` on the card) | The spread row leaves the card. `hasSpreadSample` stays for the map's `· N rated`. |
| `plan-tab.md`, the tide chip `N on tide`, `best of N` | Leaves the card. |
| `screen-spec.md` §4/§5/§6.7 D7 (amended 2026-11-24), the lens count `6 spots · 4 windows` | Deleted. |
| `screen-spec.md` §5 item 6, §6.2 D2 Watching, §10; `watching-month-rules-plan.md` | No Watching group (SB3). |
| `screen-spec-plan.md`, `collapse-and-topic-pips-plan.md`: Open all / Close all | Deleted (SB3). |
| `comingUpOpen.js`: entries within 30 days start open | Only watched entries start open (SB3). |
| `roles-and-gating.md` :45/:54/:57 (Watch in an open entry; the locked tide row as the worded upsell; the S5b-2 line) | Reworded for closed-by-default rows (SB3). |

## Accepted losses (owner, 2026-12-02: "accept those losses")

The reviews found three facts with no exact home one level down. They are dropped deliberately, as the handoff deletes
the surfaces that carried them:
1. the tide chip's **`best of N`**, which ranked a window's tide fit across the week (the map's tide strip counts aligned
   spots per window but does not rank windows);
2. the week-wide lens **count** (`116 spots · 7 windows`); per window the map's counts footer says `N of M shown`;
3. the `top N%` of the year per tide day and the dashed average range (the handoff deletes them by name); a tide run
   keeps its `+1.9 m vs avg` delta in the facts line. *Reversed 2026-12-15 by the owner ("I'd like it back"): see SB4.*

## SB1, This week cards (`WindowFirstHeatStrip.jsx` `renderCard`)

**The card face:** the event tag and thumbnail (as today), the time row with the verdict word and the star mean (as
today), the **sky** row (SK2), and the **place line**: the best place's name with its sky symbol and its tide glyph
(`wf-heat-best-tide`, kept), or `Nearest: <region>, beyond <tier>` / `Nearest: <region>, no route from <origin>`. Kept
because the handoff does not list them: the blanked-reason note, warnings, topic clocks (`.wf-hc-tw` stays), the clear
line, the best-bet and Ask-pick marks, the stood-down hatch on the thumbnail, and the card button.

| Removed from the card | Code | Where it now lives (desktop / phone) |
|---|---|---|
| `within 45m` scope line + reserved row | `wf-heat-scope*`, `reserveScope`, `.wf-hc-scope*` | lens bar Drive buttons; map window pill `wf-win-verdict-scope` and header best fact `… within 45 min`. A Lite (shaped) card's scope is the thumbnail's dashed outline and the kept picks group (`wf-heat-picks-note`). |
| `SPREAD (…)` label and qualifier | `wf-heat-spread-row/-label/-qualifier`, `spreadQualifier`, `PICKS_QUALIFIER` | as above |
| spread histogram, unrated bar | `wf-heat-spread*`, `.wf-hc-sprow`, `.wf-hc-sk`, `.wf-hc-hist*`, `.wf-hc-hb*` | the map view: each spot's rating in the List, unrated and stood-down spots drawn as such on the map and in its legend |
| best place's star chip (`3★+`) | `wf-heat-best-rating`, `.wf-hc-rt` | map header best fact `best N★ name` (same `bestReachLine`); the List |
| `N/M rated`, `none rated yet`, `· N rated` | `wf-heat-spread-note`, `wf-heat-thin`, `.wf-hc-thin` | map pill `· N rated` (**SB1 un-hides it on the phone**: `.wf-win-verdict-count` is `display:none` at ≤639 px today), the counts footer (desktop), the List count |
| `∿ 9 on tide` (Pro by data) | `wf-heat-tide-chip`, `.wf-hc-tide*` | `MapTideStrip` footer (desktop) / `MapPeekTideSection` (phone), Pro; Lite keeps its locked teaser |

- **Accessible name** (`WindowFirstHeatStrip.jsx` ~:1884-1954): keeps the label, time, verdict, **`N star average`**
  (the mean stays visible), the blanked reason, stood-down words and **`stoodPhrase`** (the hatch's count is spoken),
  the best/nearest clause, both sky clauses, topic clocks, warnings, clear line, best bet, Ask pick. Drops the scope,
  the `N rated` clause, the pool/bands clause and the tide-chip clause; remove the `rated === 0 && poolTotal > 0`
  branch that suppresses `bestSpoken` (it only existed because the pool clause said "none rated yet"). The nearest
  line is spoken from the same string as shown (`nearest <region>, beyond <tier>`). Guard
  (`WindowFirstHeatStripLabelInName.test.jsx`): add `wf-heat-mean` and `wf-heat-best` to `visible`, normalise `:` and
  `·` in the comparison, add beyond-reach and no-route variants.
- **Keep / delete in utils** (the builder greps every import before deleting):
  - keep `buildSpread`, `hasSpreadSample`, `SPREAD_MIN_RATED_*`, `bestReachLine`, `verdictBeyondReach`,
    `verdictScopeText/Spoken` (map, Find), `STATE_WORD`, `TideWave`, `card.pool`;
  - delete the now-unread `windowFirstSpread.js` exports (`spreadBars`, `unratedBar`, `spreadCountLayout*`,
    `spreadTitle`, `formatSpreadCount`, `spreadRowState`, `spreadQualifier`, `poolWithinReach`, `spokenPoolPhrase`,
    `spreadBandsSpoken`, `unratedPhrase`, `noRouteClause`, `stoodSpreadTitle`, `poolPhrase`, `spreadColumnWidthPx`, …);
    `utils/windowFirstThinSample.js`; `utils/windowFirstTideRun.js`; `card.tideFit` / `tideFit()`; `scopedThinCount`
    client copies (and `ReachVerdictResponse.thinCount` on the backend if nothing else reads it); `reachUnroutableCount`,
    `card.reachedTotal`, `withinReachCount` if unread; and their tests.
  - Strike the orphaned members from `architecture-decisions.md` "Backend-heavy" (card `tideFit`/`tideRun` from
    `windowFirstTideRun.js`, `thinVerdictCount`, the Spread histogram A10, the `spreadRowState` half of A27,
    `scopedThinCount`, `reachedTotal`/`withinReachCount`). Keep the served `tideRun` row used by `fourDayTiles`.
- **Gone note**: fork `renderEmpty`. Only the `morningGone` case becomes a one-line div (no border, no reserved height):
  `Sunrise 07:58 · gone`, the time taken **verbatim** from the shell's `light` prop (passed to the strip), the `·`
  `aria-hidden` with an sr-only `, `. When the plan's origin is not home (the light is home's), or there is no light,
  it reads `Sunrise · gone`. `past the end of the forecast` keeps `.wf-hgap` unchanged.
- **Key line**: only the legbar, the two text spans and the three swatch keys (`:2657-2687`) leave. The `wf-heat-foot`
  container stays to hold the Lite `wf-heat-bestbets-upsell` door and the `wf-heat-picks` group; their tests stay green
  unchanged. The key's meanings (poor → worth it colours, later days hazier, not rated yet hatch, stood down, no places)
  are added to the guide section the This week `?` opens (`reading-the-forecast#fixed`, retitled to cover the key).
  The `?`'s label becomes "What the colours and outlines mean".
- **Run age**: `wf-heat-runage` leaves the strip. The movers line (`wf-heat-change`) keeps its own age, unchanged
  (Pro/Admin in practice: `topMovers` is empty on a shaped Lite body). The age is offered in the `?` panel as a note:
  `openGuide(page, hash, { returnFocus, note })` → context state → rendered in `GuideHeader` under the `h2` as a `<p id>`;
  `aria-describedby` on the docked aside and the dialog, a `describedBy` prop on `BottomSheet`. Every `openGuide` call
  sets `note: note ?? null` (no stale note), and the note hides once the guide navigates to another page. Only This
  week's `?` passes it.
- **Allowlist** (`controlsStandard.allowlist.js`, must match exactly): `arrow-go` for `WindowFirstHeatStrip.jsx` (the
  `poor → worth it` arrow) to 0; `css-font-9` loses the spread counts; `css-radius-off-token` loses `.wf-hc-hist*`.
  Update screen-spec C8's text.
- Screen spec: record "the key is reference material, not furniture", the card face, the gone note (its §4 height),
  and delete the §4 text naming removed rows.

## SB2, header

- `UP vX` is **already admin-only** (`App.jsx` :1039-1046 passes the pill, dot and status line only when `isAdmin`,
  phone included). No change; the PR says so. Add the missing App-level test that PRO and LITE readers get no pill.
- Delete the lens count: `CountText`, `formatLensCount` and their tests, the count-only CSS rules, and the shell props
  only the count reads (`spotCount`, `reachedCount`, `reachMeasured`, `windowCount`). Keep `.wf-lens-res` /
  `.wf-lens-count` and the `--verdict` modifiers, which hold the verdict line. When there is no verdict, the readout
  renders nothing; on a phone the `?` and the lens marks (today only / Pro / Back to …) move into the segments row.
- `planning.html` stops describing `12 spots · 6 windows`; §4's lens row and §5 item 2 drop the count.

## SB3, Further ahead (`FurtherAhead.jsx`, `WindowComingUpEntry.jsx`)

**Row structure** (C3, the whole row is the button):
```
<div role="listitem" class="wf-cu-ent">
  <button type="button" class="wf-cu-row" aria-expanded aria-controls={panelId}>   (no aria-label)
    date · [BookmarkMark aria-hidden + sr-only "watching, "] name · tags · metric · <Chevron/> (default: ⌄ closed)
  </button>
  <div id={panelId} hidden={!open}> … </div>
</div>
```
- The date is `buildDateRail`'s text (`Sun 13 Dec`, `23–29 Dec`, `30 Dec–2 Jan`) in plain mono in a 118 px column
  (narrower on a phone), with an sr-only "to" for ranges. No boxed tile. Separators are real spaces or sr-only commas so
  the name reads cleanly; a `labelInNameResult` test covers the row button. `wf-cu-toggle` and its padding reserve go.
- **Tags** on the row: NEW, BIGGEST UNTIL (`superlative`), In next 4 days, the metric, and a `Pro` mark when
  `lightRowsWithheld` is true (so a closed row tells a Lite reader something Pro is inside).
- **Warning rows** keep, closed, what `WindowComingUpWarning` always draws: the chip, "Raised from …" and the Met Office
  attribution with its link (licence).
- **Default open:** only watched entries. Session overrides stay. When the Watch control changes, the row's current open
  state is first stored as the reader's own press, so unwatching never closes the panel holding focus.

**Opened panel**, in order:
1. `in N days` and one or two sentences in Plex Sans: `prose`, else `detail` (add `detail` to `buildEntryView`);
2. **the facts line** (owner, 2026-12-02): every served `facts` row in served order, joined with ` · `, in mono; for a
   tide run, `+1.9 m vs avg` from `tide.delta` leads it (the sparkline graphic is dropped). The Lite locked row
   (`coming-up-tide-light-locked`) and the "How tide entries work" `?` stay with it;
3. coincidence lines (one line each);
4. the day strip with PEAK and its doors, without the AVG axis, `top N%` pills, range bars or metres labels. When any day
   is dimmed or outlined, one short caption stays (`dimmed · no forecast yet`, `outlined · just short of spring`); the
   longer `no forecast for this day / these days yet` sentences go;
5. the action door or withheld note (`entry.action`, a quiet button: the card is no longer itself a button);
6. the S5b-2 `outsideLine` stays in the panel, and the `outsideDoor` (outside the panel) carries it in its own `note` so a
   closed row's door is still explained; update the doorId rule;
7. Watch / Watching (`WatchDateControl`), only here.

**Removed:** `threshold` ("The other N runs …"), `aside` (the eclipse exposure note, moves to the guide), the rendered
`joinNote` ("Same cause, two effects …", moves to the guide; the field stays served, the since-line reads it), the
sparkline, the range axis. Backend: remove `threshold`, `aside`, `rangeAverageMetres` and `ComingUpDayRange.rangePercentile`
from the payload (Ask reads none of them; prompt-regression resources mention none). Keep `tide` (for the delta),
`joinNote`, `superlative`, `dayMarks`, `dayRanges`, `facts`, `prose`, `metric`, `coincidence`, `counts`. At
`ComingUpAssembler.java:455-463`, keep the `rangeAnomaly` decision as it is (it keys off `tide`, which stays).

**One chronological list**: no Watching group, no `watching-month*`. Watched entries stay in their month, marked. An
unlisted watch becomes a muted one-line row in its date's month: `<date> · <title> · no longer listed` with `Stop
watching <title>` (the existing `aria-hidden ·` + sr-only `,` pattern). Watched and unlisted rows show under every
filter. After Stop watching, focus goes to the next row, else the section heading. The toast `It's at the top of
Further ahead` becomes a line saying the row is marked. The focus-on-move machinery goes.

**Filters** move into the sticky section bar, right of the heading, **without counts**, in a `role="group"`
labelled "Filter Further ahead by topic" (outside the `h2`). A chip is hidden when the counts the list already uses
(`chipCountsOf(listed)` when trimmed, else `chipCounts(counts)`) give it 0. A remembered filter whose chip is hidden
renders as All without overwriting the stored choice; if a focused chip disappears, focus moves to All. The
`coming-up-filter-empty` note goes. Chip `min-height` uses `--h-chip`. Phone: `.wf-sec-bar` wraps; the chip row is
`flex: 1 0 100%; min-width: 0; overflow-x: auto` with block padding for focus rings and `scroll-padding-inline`; the
`?` sits after the scroller. A filter change scrolls the section to its top (focus stays, `preventScroll`). §4 gains a
row for the bar with chips (phone height and what it displaces).

**Open all** and `.wf-cu-head` are deleted.

**Tests/gates:** `e2e/a11y/a11y.spec.js` opens the first row by its button (not Open all) before the Further ahead
scans, and adds scans with This week's `?` open and at phone size with the chips in the bar. New phone smoke at 320 and
390: `scrollWidth <= innerWidth` after scrolling to Further ahead, and a tabbed row is not under the bar. Allowlist:
`css-font-9` loses the range pills and `.wf-cu-day-range-label/-metres`; `css-radius-off-token` loses the range bars.

## User guide and shots

- `this-week.html`: the card face; the Spread section goes (the map view carries the ratings); the key moves to the `?`
  (definitions in `reading-the-forecast#fixed`); "this morning has gone" becomes "gone".
- `further-ahead.html`: one-line rows, opening a row, `in N days` inside it, Watch inside the row, filters by the
  heading, the Pro mark; remove Watching, the stats lines and Open all; add the supermoon "same cause, two effects" and
  lunar-eclipse exposure notes; re-pin the tide figure from scratch.
- `reading-the-forecast.html`: spread/hatching on cards points at the map view; `#fixed` gains the key.
- `planning.html`: drop the lens count. `roles-and-gating.md` and `plan-tab.md` updated with the code.
- Shots (`frontend/scripts/guide-shots`): retake every This week card shot and every Further ahead shot, plus the hero
  `this-week-phone` and `shot-ahead`, from a local build; alt text matches what is shown; editorial guide rules apply.

## Acceptance

- Cards show the face above; each removed fact is reachable per the SB1 table, or is one of the accepted losses.
  Nothing becomes visible to a reader who could not see it before; every Lite upsell is still reachable.
- Further ahead is one chronological list of one-line rows; only watched rows open; no 0-count chip, no Open all, no
  stats lines; Watch only inside an opened row.
- Page height at 1280 px drops by at least 30% on the illustrative data. axe passes. Coverage floors hold.

## SB4, the day range bars return (owner, 2026-12-15)

The owner reversed accepted loss 3. An opened tide-run row's day strip again draws, per day, the `top N%` pill, the
range bar, the metres label, the dashed AVG line and the `AVG / range` axis, exactly as before SB3 (#2051, commit
`b29f24bab`). **The tide sparkline returns too** (owner, 2026-12-15, later the same day), at the head of the facts block;
its label already carries the range and the `vs avg` delta, so the facts line drops its `+x m vs avg` lead whenever the
sparkline draws and keeps it only where no sparkline can (no served phase). Everything else SB3 did stays (one-line
rows, the compact facts line, the short captions).

- **Backend**: `ComingUpDayRange.rangePercentile` (NON_NULL) and `ComingUpEntry.rangeAverageMetres` (NON_NULL) return
  to `/api/almanac`, filled by `ComingUpAssembler` from the same year sample as before; the coincidence line's
  `top N% of the year` reads the served day percentile again rather than the server-internal one. `ComingUpTide.delta`
  reverts to its pre-SB3 doc (it uses the served average when present). The role shaper and the Lite strip are unchanged
  (range bars were never Pro-only).
- **Frontend**: `ComingUpTideSparkline`, `comingUpSparkline.js` and their CSS and tests return;
  `comingUpFeed.js` serves `rangeScale`, `rangeAverage` and the per-chip `rangePercentile`/`rangePeak`
  again; `WindowComingUpEntry.jsx`'s `DayChips` gets back the ranged columns, the axis, the per-chip accessible range
  and rank text and the under-row note; the CSS and `comingUpRangeBars.test.jsx` return. The SB3 caption wording stays.
- **Guards**: the controls allowlist regains the range-pill entries it lost in SB3 (screen-spec C8 amended).
- **Docs**: screen-spec, `hot-topics-tides-eclipse.md` and `api-endpoints.md` say the bars are back. The public guide's
  `further-ahead-tide.webp` and its alt text are left for a follow-up retake.

## SB5, the tide threshold line returns (owner, 2026-12-15)

The owner asked for the threshold line back after SB4. A tide run's opened panel again shows the server's comparison
with the other tide runs in Further ahead, e.g. `The other 4 runs in this window ranged 3.6–4.3 m.`, as before SB3
(`b29f24bab^`). Only `threshold` returns; `aside` (the eclipse exposure note) stays in the guide.

- **Backend**: `ComingUpEntry.threshold` (nullable) returns to `/api/almanac`. `ComingUpAssembler`'s superlative pass
  sets it again (`markTideSuperlativesAndThresholds`, `thresholdLine`), over the eligible runs only and before the
  merge, exactly as pre-SB3; it is copied onto a merged entry whichever topic hosts, as before. Ask reads it no more
  than it did before (none).
- **Frontend**: the opened panel renders it as a muted mono line after the coincidence lines and before the day strip
  (pre-SB3 it followed the facts and the aside; the facts line and coincidences now come first). Its size uses the
  facts line's on-scale token, not the old 10 px (screen-spec §3 C8).
- **Docs**: screen-spec's Further ahead panel list, `plan-tab.md`, `api-endpoints.md` and `architecture-decisions.md`
  (where SB3 struck `threshold`) say it is back.
