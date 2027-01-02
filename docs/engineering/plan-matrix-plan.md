# Plan matrix — the day/window matrix replaces the strip-plus-list (design v3)

> **Superseded in part (2026-11-20):** the window popup, the pick dialog and their field map, region rail, prose slot and topic rows were deleted by `glance-to-map-plan.md` (G2b/G2c); a Glance card opens the Map. Read this document's popup-only parts as history.

**Status: COMPLETE — M1–M5 are all on `main` (M5 as `4627898b`, #599). The flag flip is the owner's call and this series no longer blocks it; §11 states what it still waits on, and §11c is the list to read before flipping.** Written 2026-08-20 against the v3 design bundle at
`docs/design/plan-matrix/` (README.md there is the pixel-level spec; this document is the port
plan). Base: main at v2.18.14, heat-field series P0–P8 complete and merged, window-first flag
still defaulting to v1. The plan itself was adversarially reviewed before landing (six lenses,
sixteen charges, per-charge refutation): fourteen survived and their corrections are folded in
— notably A21 (no served window-level prose exists; the bundle's `Window.lead` collides with
the codebase's boolean `card.lead`), A8's two join rules (NIGHT topics bucket onto the *next*
morning's card; aurora/NLC serve populated `regions` lists that are NOT eligibility rosters
and must be exempted from the scope filter by type), and M3's sticky-chrome tasks. The six §8 owner decisions were all resolved by the owner on
2026-08-20 (recommendations adopted) — no phase is decision-gated.

### Phase log

Later phases append a row. `notes` is what a reader of a *later* phase needs and would not get
from the diff. The `commit` cell names the phase's **merge** commit on `main`, filled in after the
PR lands — a phase cannot name its own hash, since writing it in changes it.

| phase | branch | commit | date | notes |
|---|---|---|---|---|
| M5 — the sweep | `feature/plan-matrix-m5-sweep` | `4627898b` (#599) | 2026-08-21 | The settling commit: the promoted strip deleted, the copy sweep run, the accessibility adjudication made, and everything measured in a **real browser** (headless Chromium via Playwright — the Browser pane's `visibilityState: 'hidden'` suspends RO/IO and rAF, which three phases hit). Seven prosecutor lenses over the whole v2 surface then found more than the build did, and **six of the fourteen things below are theirs**. **Fourteen things a later phase should not rediscover.** (1) ⚠️ **A22 RESOLVED, both ways: `inert` on lower layers, and NO third layer.** Three `aria-modal` dialogs stood open at once and a Tab walk out of the topmost sheet reached the masthead's search button on press **17** and the popup underneath by press **34**. `Modal`'s new `stacked` opt-in fixes the covering (`inert` + no `aria-modal`), and the third layer is now refused outright rather than ordered — it was reachable only through the masthead button, which was bypassing the guard `/` had carried since M3, and it **rendered broken**: every `Modal` is `fixed inset-0 z-50`, so paint order is DOM order and the sheet painted its scrim and its whole card over the search panel. Photographed. (2) ⚠️ **`stacked` is a PROP, so it blurs before any effect in the commit.** It lands in React's mutation phase, which beats `useDialogFocus`'s reading of `document.activeElement` — so opening the location sheet from a field chip recorded `<body>` as the place to go back to and Escape dropped the reader at the top of the document. **Intermittently**, because it races the passive flush: the spot-card route passed three runs and failed under instrumentation. Fixed inside `Modal` (a dialog records the last control focused *inside itself* and restores it when uncovered) — and ⚠️ **from `pointerdown` as well as `focus`, because macOS/iOS Safari does not focus a `<button>` on click**, which would have left the fix Chromium-shaped on the exact gesture it was measured against. (3) ⚠️ **A stacked LAZY dialog left the page with no live layer at all.** `stacked` is synchronous and the covering layer arrives when its chunk does; with the sheet's chunk throttled to 2.5 s the page held **one dialog and zero live layers** for the whole fetch — popup inert, controls and Escape dead, `fallback={null}` rendering nothing. A regression `inert` introduced. Mitigated by warming the two lazy stacked chunks when the popup opens (every route to them starts there); the real fix — gate `stacked` on the covering layer having mounted — is named in §11 rather than smuggled in. (4) ⚠️ **THE REACH CLAIM WAS WRONG ON SIX SURFACES, and the sweep fixed one.** An unknown drive passes every tier (§2.5), so for a reader with no home postcode nothing is gated and every "within reach" names a filter that never ran (§6 clause 7). M5 fixed the popup's footer; three lenses independently found it still standing on the popup header, its two absence sentences, its per-window quiet sentence, the matrix card's own empty word and tooltip, the **lens readout** (§4 A7's "one count statement on the page") and search's figure caption. `card.reachMeasured` is now the single producer and six surfaces read it. (5) ⚠️ **The chip separation rule was applied to boxes that are not targets.** `placed` holds the hint corner, the region labels and the chips, and only the chips are controls; a chip resting `BOX_GAP` above the 24px hint corner is 23.1px away and would have been dropped **unconditionally**. Three lenses charged it. `target: true` is a flag on the box for that reason. (6) ⚠️ **The 2.5.8 case moved from Equivalent to Spacing because Equivalent was measured breaking**: with a region focused the strip filters to that region while the chips only re-order, so **two of six chips named places with no card in the dialog**. `MIN_TARGET_SEPARATION_PX` (24) costs nothing on the seeded roster — one pair moved, five chips still drawn. (7) ⚠️ **`inert` is a silent no-op in this jsdom** (`'inert' in HTMLElement.prototype` is `false`) and **React 19 drops the string form** `inert=""` while rendering the boolean — two silent no-ops stacked. Assert the ATTRIBUTE in jsdom; measure the behaviour in a browser. (8) **Measured redraw, paired in one session.** Twelve-step width storm 1280→840: **7 long tasks / 465 ms** without the throttle, **1–2 / 77–146 ms** with it, **0** with the matrix `display: none`. Origin move 1 task / 75 ms; `document.fonts.ready` 0; popup open (the seventh canvas) 0. Budget 1.41 M device px over 7 canvases at DPR 2. (9) ⚠️ **The `useHeatCanvas` mitigation is a LEADING-edge throttle, not the debounce the design's word suggests** — a plain trailing debounce costs 170 ms of blank on a pane revealed from `display: none` (its retry budget is already spent) and delays every one-shot change for a coalesce that was never going to happen. (10) **`geo` survived the component moves and got better**: it is statically imported by the shared `useHeatCanvas` chunk rather than by the strip's, so the matrix and the popup share one copy; the entry's static graph is `conversions, leaflet, locationTypes, planningArea, prop-types, react, scoreRamp` and holds no `geo` (the `geo-*.js` string in the entry is Vite's `__vite__mapDeps` preload table, not an import). (11) ⚠️ **Stepping a window and picking a region announced NOTHING** (SC 4.1.3): both replace the whole dialog while focus stays put, the dialog is not keyed so its accessible name is never re-read, and the `n/6` counter is `aria-hidden`. An always-mounted `role="status"` now carries the window, its place in the six, its verdict and — on a pick — the region and its count. (12) **Two copy findings that need two surfaces on screen at once** — the prose slot's `N of its locations below` printed the same integer the strip's footer printed 250px lower against a different whole (`9 of its locations` vs `9 of 209`, with the served `across 69 locations` between them), and the footer's `· within 45 min` described a filter that had gated nothing. Both fixed; the first is a recorded deviation from this plan's §5. (13) **§6 clause 3 is RETIRED, not passed** — it is entirely about the promoted strip; struck in `window-first-redesign-plan.md` §6 and §6a rather than left to pass vacuously. (14) ⚠️ **`window.matchMedia`, `ResizeObserver` and `requestAnimationFrame` all work in headless Chromium via Playwright** (`chromium.launch()` from `frontend/`, no `executablePath`) — the honest instrument for every claim the pane cannot make. **Observations recorded rather than fixed**, with reasons in §11: the two 403s a LITE session logs are identical on v1; the reach tier stays operable with no postcode (an inert control, not a false claim); `MastheadLight`'s `sr-only` scope label announces the home place a second time in the tick line's own row; and the lens readout is squeezed to 11px of its 416px across a ~390px band of widths. |
| M4 — the location sheet | `feature/plan-matrix-m4-sheet` | `ea641abd` (#596) | 2026-08-21 | Six lenses + a per-charge pass; the browser found two things the lenses could not and refuted a third. **Seven things a later phase should not rediscover.** (1) ⚠️ **`font: inherit` after `line-height` silently zeroes the line-height** — `font` is a shorthand and the CSS-wide keyword sets every longhand, so `.wf-mchip` inherited `.wf-mapbox`'s `line-height: 0` and the plate would have painted 9px tall behind 9px of text. Two lenses caught it independently and `css: false` means no test ever could; the browser measured 16.15px after the reorder. Order the two declarations, always. (2) ⚠️ **An `aria-hidden` span between two text nodes destroys the space between them.** Splitting `◍ Show on map → Tonight Sunset` around hidden glyph spans left no element boundary, and name-from-contents trims each part and joins with nothing: the name computed as `Show on mapTonight Sunset`. Hide the glyph that is *read as a word* (`◎`, `◍`) and leave the separator inside the text node. (3) ⚠️ **`opacity` cannot be undone by a child, so a de-emphasis is a selector list and every exclusion is an omission from it.** The rating chip and the date box are excluded because each carries its own background: dimming the group lightens the plate while it darkens the ink and they converge (2★ chip 4.83→4.15:1, weekday 7.02→3.20:1). The design's `.62` puts the leave-by line at 3.40:1; `.8` is 4.80 at rest and 4.63 on hover. (4) ⚠️ **Three dialogs can stack on the popup and all three were wired as *the* stacked layer** — same `escapeEnabled`, so any two answered one press twice. `openOverPopup` makes them mutually exclusive rather than ordering them, which is the smaller change and avoids the fourth layer's worth of guards. (5) ⚠️ **A handoff to the map must close the popup, not just the sheet.** `MapOverlay` is `aria-modal` with an unconditional Escape listener and `stackedOverPopup` goes false the instant the sheet unmounts, so the popup re-arms its own. The drill-down sheet had the same hole since M2. (6) ⚠️ **`requestAnimationFrame` NEVER FIRES in the browser pane** — its document reports `visibilityState: 'hidden'`, the same class of limitation M3 recorded for Resize/IntersectionObserver. The `Plan from` focus move is therefore jsdom-only verifiable; do not read `activeElement: BODY` in the pane as a defect. (7) **A shared eligibility test may share the verdict and must not share the words**: `originAction` returns flags only, because "you are already planning from here" is unambiguous on a search box's region row and claims the origin is *Bamburgh* under a heading naming a place. **Deviations recorded rather than silent:** the lead block carries one line, not the design's two (the best row is expanded below it); the date box is 52px above 639px and 34 below; the chips meet WCAG 2.5.8 through the **Equivalent** exception (every chipped place is a full-size card in the same dialog) rather than the 24px arm, with the region-focus gap named. **Left for M5 deliberately:** the third `aria-modal` layer is now reachable rather than merely documented, which is A22's adjudication input; and the drill-down sheet's own cards still open the map, which is the one place a `WindowSpotCard` still means what it says by default. ⚠️ **A scripted splice deleted `toOrigin` and only the suite caught it** — grep the export list after any range-based edit of a util. |
| M3 — the tick line | `feature/plan-matrix-m3-tickline` | `34c22bb9` (#594) | 2026-08-21 | Six lenses + verification in a browser; the browser found the phase's worst defect and the lenses found the rest. **Six things a later phase should not rediscover.** (1) **The stuck sentinel never attached, and no jsdom test could see it.** The lens bar is mounted CONDITIONALLY (on a resolved reach lens), so on the shell's first commit the sentinel does not exist; with a plain `useRef` the effect ran once against nothing and never re-ran, because its only dependency was the measured offset, which had already settled. Every test rendered a shell whose bar was present on the first commit — the one shape the defect does not reach. The fix is a state-carrying callback ref, so the node's arrival IS a dependency; the covering test mounts with `reachLens: null` and flips it. (2) **`--wf-mast-h`'s fallback may not be `0`.** `.wf-mast` is z-45 and `.wf-lens` is 20, so a bar resting at `top: 0` sits *underneath* the masthead — the page's only reach and rating controls, and the only way out of a lens that has emptied the plan, become invisible and unclickable. `0` was the correct resting position before M3 and degrades into a hidden control surface after it. Both fallbacks are now browser-measured literals (128/188 desktop, 134/270 phone). ⚠️ **Refuted, 2026-09-05:** the premise was false. `.wf-mast`'s `position: sticky` never took effect at all — its containing block is the shell's `WRAP_MAX_WIDTH` wrapper, only ~46px taller than the band — so the bar never rested under a pinned masthead and `top: 0` was never the hidden-control-surface hazard this point describes. It was the opposite defect: the bar hung a masthead's height down the viewport with cards scrolling through the band above it. `.wf-mast`'s rule and `--wf-mast-h` are deleted, the bar anchors at `top: var(--safe-t)` (identical to `top: 0` wherever no safe-area inset is reported — a sticky element sticks to its scrollport, so the root's own inset padding cannot reach it), and the reservation is the bar plus the ring again (60/136). (3) **`.wf-hc` and `.wf-tab` were never in the `scroll-margin-top` list** — the Plan tab's primary control and its navigation, reserved against nothing since M1. It cost 53.5px then and ~180px once the masthead started sticking, which is what made it visible. (4) **Two accessible names had stopped containing their visible words** (WCAG 2.5.3), both by inheritance: the nudge's label was `Set postcode` under copy reading `Set a postcode…`, and the away origin's named the base town *before* the region where the button draws the region first. A `toContain` on the `aria-label` attribute cannot see either — the covering test is `getByRole` with an exact name plus an order-preserving containment check. (5) **`ResizeObserver` and `IntersectionObserver` are SUSPENDED in the browser pane**, whose document reports `visibilityState: 'hidden'`: a freshly attached RO never delivers even its initial callback. Measured-height tracking and the stuck transition therefore cannot be verified there beyond a first paint — say so rather than claiming it. Both observers now also watch their subjects directly rather than only the shell, so a late-arriving light row cannot leave the measurement a reflow behind. (6) **`heatStripCards` already carries each window's `bestReach`** — the first cut threaded a second `cards` prop and joined on the window key to reach the identical object. **Deviations from the bundle, both recorded as §4 rows:** A22 (search over the popup — two `aria-modal` dialogs, and the anchoring kept) and A23 (`Windows here` rather than `4 DAYS`, because the sheet derives its own span and prints it). **Costs stated, not hidden:** the age is Plan-only now, dims with the pane, and withdraws when the matrix does. Charges refuted and worth not re-raising: the tick line does NOT need the deleted height-holding placeholder (the origin control sets the row's height in all three light states, browser-checked at 390px and 1280px); and `stackedOverPopup` is already the right operand for M4's stacked sheet, since `sheetSpot` is one of its terms. |
| M2 — the window popup | `feature/plan-matrix-m2-popup` | `ae77b9ec` (#590) | 2026-08-21 | Built on M1's branch while M1 was still unpushed — M2 consumes `windowFirstTopics.js` and the card pool it added — then rebased onto `main` once M1 landed as #588. ⚠️ **A scripted edit left a `useMemo` closing without its semicolon, and only CODEQL saw it** — the arm's ESLint config does not enable `semi`, so `npm run lint` is green on automated semicolon insertion; six review lenses missed it too. If a phase rewrites hook closings with a script, grep for `])$` before pushing. Six lenses + a per-charge refutation pass. **Five things a later phase should not rediscover.** (1) The verdict-badge treatment table was TRANSCRIBED out of the deleted card rather than copied, and drifted in four values — one to `--color-badge-marginal`, which `@theme static` does not define, so every "Maybe" badge rendered in inherited bone under a green suite. Two tests now guard it: the salvaged per-verdict ink assertions, and one that walks every `var(--…)` the component emits against the tokens the stylesheet defines. **jsdom does not resolve `var()`, so no cascade test can ever see an undefined token** — that second test is the only shape that can. (2) The chips are an ORDERING over the gated pool, never a filter by the focused region: built from the region-gated array, a pick erased every other region's names and the picture stopped being a comparison. (3) The popup must not print a confidence *word* where `buildWindowCards` nulls `confidence` on purpose (STAND_DOWN/AWAITING) — `resolveConfidence` infers from the horizon, so it will happily produce one, beside a badge the same line refuses to decay. (4) `applyConflictAction`'s focus move needs `button[data-testid="wf-heat-card"]`: an away day keeps its matrix cell as a non-focusable `<div>` and `querySelector` returns DOM order. (5) The dialog is NOT gated on the heat catalogue — only its field map is; gating the dialog made every matrix cell a control with no visible effect while `/api/locations` was in flight. **Deviations from the bundle, both measured:** the focused region's own label is no longer drawn (rail + prose already name it, and the space is what the chips need — 0 chips before, 3 after on a 390px phone), and the popup's single-column breakpoint is 639px rather than the bundle's 767, so the layout and the map's phone aspect band switch together. **Deferred with reasons, not silently:** the chips' `title` (region · drive · leave-by) lands at M4 with the click that makes it reachable — a `title` on a `pointer-events: none` span inside an `aria-hidden` subtree reaches nobody; `escapeEnabled`'s `searchSeed` arm is dormant until M3 puts search in the masthead, since `/` is presently refused while any dialog is open; and `buildPaneItems`' away payload (`label`/`note`/`windowCount`) now has no reader — M5 owns it, since the whole module is down to a `length === 0` check once the promoted strip goes. Charges refuted and worth not re-raising: the shared `Modal` does focus-in and restore rather than containment **by settled decision** (`useDialogFocus` records why), so "no focus trap" is not a gap; and `strip.adjacent` survives as a derivation because §7 deletes `windowFirstPromoted.js` wholesale at M5. |
| M1 — the matrix | `feature/plan-matrix-m1-matrix` | `5273a5d5` (#588) | 2026-08-20 | Six lenses + a per-charge refutation pass; the survivors are folded in and the CHANGELOG entry names them. **Five things a later phase should not rediscover.** (1) The card face is `overflow: visible` for the pick legend, so nothing inside it clips itself any more — the canvas well and the topic labels each carry their own clip, and anything new with a `nowrap` or an inline width needs one too. (2) `.wf-hc-pls > span` is a `(0,1,1)` selector: an override on a value-grid child must be written `.wf-hc-pls > .x`, or it silently loses. (3) `button.wf-hc:hover` is `(0,2,1)` and out-specifies every `.wf-hc.x` state rule — the pick and open-state borders each carry their own `:hover` arm, and a new state rule must too. jsdom cannot see any of this: it computes a selector list's specificity as the max over the list, so a sliced-cascade test here answers the *opposite* and passes. (4) The topic scope filter fails **open**, so `windowFirstTopics.js`'s two sets must together cover `TopicRarity.RANK_BY_TYPE`'s sixteen types — the test holds its own literal copy, and both have to move together. (5) Measured redraw: a full matrix repaint is 60–210 ms (median ~97 ms) over six canvases at DPR 2, against zero long tasks with the matrix hidden. The mitigation is a debounce on `useHeatCanvas`'s observer nonce, which the Map pane shares — M5 task 5. **Deviations from the bundle, both for measured contrast:** the best-reach rating is a filled `spotBadgeStyle` chip rather than bare ramp-coloured text, and the histogram sits in a `--color-heat-sea` well. **One deviation for SC 1.4.1:** today's column says the word "Today" in the weekday slot, because the bundle's reason for omitting it (the cards carry the day in their own labels) stopped being true when the card face changed. Charge refuted and worth not re-raising: the A8 scope filter DOES run at home — the bundle's own `HOME` origin is "every region in your area" at the same 180-minute rule — and `.wf-shell`'s `max-width: 1080px` bounds the widest a card can ever get, so there is no runaway-card case at 2560px. |

---

**Scope: v2 / window-first Plan arm only, behind `usePlanLayout` (default stays `v1`).** v1 is
the pilot's frozen comparison control and nothing here touches it except where a shared
component gains a caller opt-in. After this series settles, the owner flips the flag and the
v1 deletion follows — this series is what the flip now waits for.

**How to use this document.** Each phase runs the full UI review cadence (CLAUDE.md → *UI Work
— Review Cadence*): build → tests → adversarial review of the diff → fix survivors → re-verify
→ commit. Paste the relevant phase section AND §3–§5 of this document into every review
agent's prompt — an untracked plan is invisible to agents in other worktrees, and a compliance
lens with no spec returns zero findings. Review agents are read-only; anything that mutates
gets its own worktree. Re-verify every `file:line` and symbol named here against the tree
before editing — this plan was written from a survey on 2026-08-20 and code moves.

---

## 1. What this is

The v3 design keeps everything the heat-field series built — the kernel, the ramp, the origin
system, search, leave-by, movement, the location sheet — and changes the *shape of the page*:

> The six pictures ARE the plan. The verdict pills move onto the thumbnails, so the six-row
> list they used to label is deleted, along with the accordion, the per-row second map and the
> Order control. Everything that lived inside an open row opens as one popup on the picture
> you clicked. The origin is stated once, in the masthead's tick line, which is also the
> search trigger.

Three bundle facts that size this work correctly:

1. **`docs/design/plan-matrix/heat-field.js` is byte-identical to
   `docs/design/heat-map/heat-field.js`** — the kernel P0 ported (now
   `frontend/src/utils/heatField.js`) is unchanged. There is **no kernel work** in this series.
2. The bundle's `Map Tab with Heat.html` and `map-tab.js` are byte-identical to the heat-map
   bundle's copies. The Map tab (built in P4) is **out of scope** here.
3. `plan-data.js` is fixture data. Its synthetic scatter locations, its `CONF` array, its
   verdict thresholds and its `DELTA` matrix are all **prototype stand-ins for served data
   that already exists** — §4 maps each one to its real source and names the ones we
   deliberately do not port.

So this series is **frontend-only**. No migration, no new endpoint, no new backend field is
required for any phase. (§8 lists five optional backend enhancements the owner may choose
later; none blocks anything.)

### What the shipped v2 Plan pane is today (the "before")

```
WindowFirstShell
  masthead (BrandLockup · admin healthPill · ⚙ · Sign out · MastheadLight)
  rail footer (PlanOriginChip · "Home not set" · Edit reach · forecast age)
  ARIA tab bar (Plan · Coming up · Map · Operations)
  lens bar (reach 45/90/150/Any · rating Any/3★+/4★+ · Order When|Best)
  ── Plan panel ──
  WindowFirstHeatStrip        ← six thumbnails in ONE ROW + legend + change line + beyond line
  WindowFirstPromotedStrip    ← P7b, at most one per page
  paneItems list              ← WindowAwayRow | WindowFirstWindowCard (expandable rows)
      open row → WindowAttributeRow(s) + WindowRowRegionLayer
                 (WindowRowFieldMap + WindowRegionRail + WindowRegionBand)
                 + WindowSpotStrip → WindowSpotSheet
  WindowFirstDoors (HotTopicStrip · WindowFirstRegionalPanel → HeatmapGrid)
  dialogs: PlanSearch · LocationFourDaySheet · WindowSpotSheet · WindowPickDialog
```

### The "after" (v3)

```
WindowFirstShell
  masthead (unchanged row 1 · light rule · TICK LINE: origin + search + times)   ← M3
  ARIA tab bar (unchanged)
  lens bar (reach · rating — Order deleted)                                      ← M2
  ── Plan panel ──
  conflict messages (page-level)                                                 ← M2
  THE MATRIX: day columns × sunrise/sunset rows, cards carry verdict tint,       ← M1
      verdict word, spread histogram, best-reachable line, topics, pick legends
  legend footer · change line · beyond line (carried over)
  WindowFirstDoors (kept below the matrix — D-2, resolved)
  WINDOW POPUP (dialog): header · big field with location chips · region cards   ← M2
      · always-rendered prose slot · topic rows · tide row · ranked spot strip
  location sheet (v3 anatomy, new entry points)                                  ← M4
  dialogs: PlanSearch (restyled, tick-line-anchored) · WindowSpotSheet
```

---

## 2. The delta, exactly

| v3 element | Today | Work |
|---|---|---|
| Day-column matrix, sunrise row over sunset row, explicit grid placement, phone transpose | Strip is one row of six | **M1** — new layout util + component rework |
| Empty cells that say why (`this morning has gone` / `past the end of the forecast`) | Strip renders only rendered events | **M1** — derived from `renderedEvents` |
| Card anatomy: verdict word + tint, spread histogram, best-reachable line, topics named on card, `BEST BET`/`ALSO GOOD` riding the border, `SUNRISE`/`SUNSET` word | Card = dow + time + verdict + movement chip + best-bet flag | **M1** |
| Drill-down as a popup over the plan | Inline accordion row | **M2** — transplant existing row internals into a dialog |
| Region pick swaps prose + repaints field, never moves furniture; prose slot always rendered | WindowRegionBand appears on selection | **M2** |
| Location chips on the big field (greedy placement, from the same pool as the cards) | Field has region labels only | **M2** |
| Topic rows in the popup (science `i`, scope note) | Full topic detail lives only in HotTopicStrip behind the doors | **M2** — client join of `Badge` → `hotTopics` |
| Six-row list, accordion, Order control, away rows, per-card lens-empty states | All live | **M2** — deleted; conflicts move page-level |
| Origin control + times as the masthead tick line; origin chip/rail footer deleted | PlanOriginChip in the rail footer; MastheadLight renders times | **M3** |
| Search anchored under the masthead; result rows gain best-figure + action chips; better folding | PlanSearch is a centred Modal with plainer rows | **M3** |
| Location sheet v3 anatomy; opened from popup chips + spot cards; `Plan from <region>` / `Show on map` footer | P8 sheet, search-only entry, no footer actions | **M4** (D-3/D-4 resolved: yes to both) |
| Promoted strip: none in v3 (topics ride the cards) | P7b ships one per page | **M5** (D-1 resolved: delete) |
| Change line under the matrix; per-card movement chip deleted | Both exist on the strip (P6) | **M1** carries the line over; the chip dies with the old card face |

Not ported at all (prototype stand-ins — see §4): client verdict thresholds, numeric
confidence, the `DELTA`/`RUNAGE` fixtures, synthetic scatter locations, the `needs:
coast/lake` eligibility attribute, the fixture's per-window `lead` prose (`Window.lead` is a
prose sentence in `plan-data.js`; the codebase's `card.lead` is an unrelated **boolean**
lead-card flag — see A21), the viewport toggle and its localStorage key.

---

## 3. Ground rules in force (inherited, not negotiable)

These are the standing decisions from `docs/engineering/heat-field-plan.md` (D-rules, §5
performance, §8 traps), `docs/engineering/plan-verdict-consolidation-plan.md` (§3, §7),
`docs/engineering/plan-panel-data-contracts.md`, and CLAUDE.md. The adversarial review of
every phase checks the diff against this list.

1. **Verdict words, region means, best/also picks and confidence are server-owned** (heat-field
   D3; consolidation §3 "the client aggregates nothing"). The design's `vCls`/`vWord`
   thresholds (≥3.7 / ≥2.8) and its `◐ 65%` numeric confidence are prototype stand-ins and are
   **not ported**. Verdict = served `DisplayVerdict` via the existing `VERDICT_LABEL` map;
   pick = served `BriefingWindow.pick`; confidence = the served three-tier `Confidence`
   rendered through `confidenceUtils` (fill-decay + `ProvisionalMark`), and the kernel's
   `conf` scalar comes from the tier via the existing `fillScale`, exactly as the strip does
   today.
2. **One colour ramp** (D2): `utils/scoreRamp.js` is the single source. ~~v1's
   `markerUtils.RATING_COLOURS` stays frozen.~~ **Struck 2026-08-25 (v1 retirement D3/D4):**
   the opposite is now true — `RATING_COLOURS` is deleted entire and `scoreRamp` is the map's
   only colour language (`docs/engineering/v1-retirement-plan.md` §4.2).
3. **The lens never filters the field** (heat-field §3/§4.5): reach and rating gate cards and
   lists, never the heat. Only the *framing* (origin scope / planning area) changes what the
   field draws.
4. **Privacy seam** (plan-panel-data-contracts): anything home-derived (reach, drive times,
   leave-by, planning area) stays client-side or on never-ETag'd `/api/user/settings*`
   endpoints, and never rides `GET /api/briefing`. The away-origin drive map builds from the
   shared region matrix **alone** and never borrows home `distanceMiles` (`planOrigin.js`
   module header).
5. **No counts of our own data as facts about the sky** (window-first §6 clause 4; heat-field
   §2.6). The matrix header carries no roster count; the spread histogram's tooltip counts
   *places within reach by rating* (the same statement the lens readout already makes), never
   "N of M scored". ⚠️ **A27 (2026-09-29) is a narrow, dated exception**: below the histogram's
   minimum-sample gate the VISIBLE row prints the compact `N/M rated` in place of a picture — a
   disclosure that the picture itself is missing, not a count standing in for one — but the
   accessible sentence says it in words, `N of M rated`, never the row's own "/" (a screen reader
   voices a fraction-shaped string as a number, not as two counts). See A27. ⚠️ The same slot also prints the per-band counts under the bars (2026-10-15, A28) — places by rating, the tooltip's own statement, not a count of scored data.
   ⚠️ **Dated exception, 2026-12-28** (`verdict-words-plan.md` §6, items 13 and 14): beside the word, where the region
   mean prints today and nowhere else, the card may say how many places are worth it ("23 of 38 places"). Both
   integers are served (`worthItCount`, `placeCount`: places rated 4 or 5 out of the sky places there are to rate,
   not out of those scored) and the browser adds nothing up. The count is one region's, so it names that region; a card
   too narrow for that prints `23/38`, only beside "Worth it" and only where the best place is in the region counted,
   with the words in its spoken sentence.
6. **Degrade is silence, never synthesis** (P6): no movement basis → no change line and no
   delta chips, never a fabricated `—`; a null tide rollup → no tide row; a missing gloss →
   the explicit null path `WindowRegionBand` already has.
7. **Movement wording**: 'moved at'-family vocabulary from `utils/movement.js`, one age per
   screen (`generatedAt`), never "since <previousGeneratedAt>" alongside it. The bundle's
   "Since your last look 52m ago" copy is **adapted to the shipped vocabulary**, not the other
   way round.
8. **Performance invariants** (heat-field §5): cull + 3×3 bucketing untouched; draw after
   layout with the `useHeatCanvas` measure/retry contract (MIN 21px, 30 tries); per-card
   measurement where card widths differ; DPR cap 2; grid dials never below 3 unmeasured; no
   heavy synchronous paint in the same tick as an animated fitBounds.
9. **Tokens**: new CSS tokens go in the `@theme static` block in `frontend/src/index.css`
   (plain `@theme` gets pruned — the `--color-plex-panel` empty-string incident); JS hexes
   live in `scoreRamp.js`; token liveness is a browser-verification claim, not a jsdom one.
10. ~~**Shared components get caller opt-ins** (`heat`, `serverCellRating` precedents): any edit
    to `HotTopicStrip`, `HeatmapGrid`, `MapView`, `DateStrip`, `Modal`, `BrandLockup`,
    `HealthIndicator` or anything in `components/shared/` must leave v1 byte-identical
    without the opt-in, with a pinning test per surface.~~ **Discharged 2026-08-25** (v1
    retirement D3, `docs/engineering/v1-retirement-plan.md` §4.3): v1 is gone, so no edit to a
    shared component needs a v1 pin any more. `scrollable`/`serverCellRating`/`ramp`/`heat`
    opt-ins named here were themselves collapsed or removed by the same series (§3.2/§3.3).
11. **Spot data joins are locationId-first, name-fallback** (`heatSpots.js`, P8's
    `buildScoreIndex`); the provider's name-keyed `scoreIndex` is **not** read by any new
    surface — raw `scoreRows` are. Region names join byte-identically, never normalised.
12. **A rating that does not mean sky colour never reaches the field or a pool** — the
    existing sky-subject gate (`isSkyPromptCandidate` filtering in `heatSpots.js` /
    `windowFirstCards.js`) fronts every new derivation (spread histogram, best-reach line,
    chips).
13. **`leaveBy`/`SETUP_MINUTES` stay the single client producers**; `spot.driveMinutes` has
    one producer (`effectiveReachById` overwrite) — nothing adds a sibling drive figure.
14. **Away windows are divs, not buttons** (P2): a control with no visible effect is banned.
15. **Accessibility**: dialogs are real dialogs (the shared `Modal`); canvases stay
    `aria-hidden` with a visually-hidden per-card sentence (the strip's pattern); an
    `aria-label` replaces content, so any label naming a count must count what is actually
    rendered; role queries with accessible-name assertions in tests.
16. **Frontend test standards** (`docs/engineering/frontend-test-standards.md`) bind every
    phase: fixture factories shaped by the real derivers, fixed clocks never landing on the
    real today, `css: false` discipline with sliced-stylesheet cascade tests where the
    cascade itself is load-bearing, named degrade-path tests, no render-only tests.
17. **Git**: never push; CHANGELOG on every meaningful commit; conventional commits; the plan
    doc's Status and phase row update in the same commit as the phase.

---

## 4. Design → build adaptations (where the bundle and the codebase disagree)

Each row is a deliberate decision, made once here so no phase relitigates it.

| # | Bundle says | We build | Why |
|---|---|---|---|
| A1 | `verdict(avg)`: ≥3.7 Worth it, ≥2.8 Maybe | Served `card.verdict`/`verdictLabel` (top-region `DisplayVerdict`) | Rule 1. The served window verdict is already "the top region's mean-rating band" — the same semantics the bundle approximates. |
| A2 | `CONF = [0.95 … 0.57]`, `◐ 65% confidence` in the popup header | Served three-tier confidence; kernel `conf` via `fillScale`; popup header shows the tier treatment (`ProvisionalMark`/fill-decay), no percentage | Rule 1 / heat-field D3, which rejected this exact percentage once already. |
| A3 | `average 4.1★ across 40 locations` in the popup header | **Dropped.** Header keeps: best-in-reach star, confidence tier, movement | A client cross-location mean is the aggregation class consolidation Phase 3 removed; and heat-field §9.3 already flags quality-said-four-times as the disease this redesign cures. |
| A4 | Exactly one `BEST BET` + one `ALSO GOOD`, recomputed per origin scope | Served `BriefingWindow.pick` only. Under an away origin the pick is withheld when it names an out-of-scope region (existing behaviour) — so an away plan may legitimately show **no** pick legend | Rule 1. Recomputing picks per scope is server-owned math. Deviation from the bundle stated in §8 (D-5) with an optional backend follow-on. |
| A5 | `DELTA` per region×window, `RUNAGE`, "Since your last look 52m ago" | Served `meanRatingDelta` + `previousGeneratedAt` (V144 movement channel, live since P6); change line keeps `movement.js` wording and the single `generatedAt` age | Both exist server-side already; Rule 7 governs the copy. |
| A6 | 204 rated locations, 51 named; synthetic scatter for field legibility | The real roster (~100–140 named locations), no synthetic points, coverage clamp leaves empty ground empty — as shipped since P0 | Never synthesise. The old bundle said it itself: "scatter locations exist only to make the field legible at mock scale". |
| A7 | `204 rated locations · 51 named` section-head count | No roster count in the matrix header; the lens readout (`formatLensReadout`) remains the one count statement on the page | Rule 5; duplicate statements are the disease (§9.3). |
| A8 | Topic `needs: coast/lake` attribute; eligibility derived from location properties; origin move edits the topic list | Client join in ONE util, two rules. **(1) The join** replicates `PlanWindowProjector.keysFor` exactly: badge `B` on window `(date, targetType)` matches a `hotTopics` entry with `topic.type === B.type` whose served `topic.eventType`+`topic.date` bucket onto that window — `SUNRISE`→`(date, SUNRISE)`, `SUNSET`→`(date, SUNSET)`, `NIGHT`→`(date, SUNSET)` **and** `(date+1, SUNRISE)`. Key on the served `eventType` field, never a client list of types — a naive `topic.date == card.date` equality silently loses every NIGHT topic (aurora, NLC, meteor, supermoon) on its morning card. **(2) The scope filter** intersects `topic.regions` with the current scope and drops an empty intersection **only for region-scoped topics** (tide, inversion, dust, snow, bluebell classes). Whole-sky types (AURORA, NLC, METEOR, SUPERMOON, EQUINOX, ECLIPSE) are **exempt by type** — a client type map, the `topicCertainty` precedent — because their served `regions` list is populated but means something else (aurora's is Bortle-enrichment coverage, NLC's is where-it's-clear-tonight), so an intersection test would delete aurora from every away plan. The popup scope note (`<n> region(s) in scope`) renders **only** for region-scoped topics, from the same intersection; whole-sky topics get no scope count | No `needs` attribute exists and none is needed — but `regions` is NOT a uniform eligibility roster: its semantics differ per strategy, so eligibility-vs-conditions must be split by type on the client. Zero backend. |
| A26 | *(added 2026-08-30, after v2.19.9 — this row amends A8 rather than sitting beside it)* Tide topics bucket by **type** onto **both** windows of their date, ahead of the `eventType` switch | `PlanWindowProjector.keysFor` tests `isDayScoped(topic.type())` first; the client mirrors it with `DAY_SCOPED_TOPIC_TYPES`, pinned to the backend predicate by a parsing drift canary in `windowFirstTopics.test.js`. The badge is built **per window key** (`badgeFor`), so the non-aligned window carries its own nearest water — read from the served `BriefingWindowTide`, never re-derived | ⚠️ **This is a deliberate departure from A8 on two counts, recorded because A8's value depends on being the complete list.** (1) A8 says "key on the served `eventType` field, **never a client list of types**" — this adds exactly such a list. It is debt with a named exit: `isDayScoped` should be a **served field** on `HotTopic`, written by `HotTopicEventEnricher` (which already owns this decision and already special-cases these two types), following `TopicRarity`'s precedent that "the client reads it off the wire". That would delete the client set and the canary together. (2) The design bundle is **not** authority for the two-window placement — its `WTOPICS` mock puts `ktide` on one window per day. The bundle *is* authority for the per-window **detail** (`{t, d}`), which is what `badgeFor` restores. Reason for the change: placing a day-level claim by a window-level fact left evening cards on a spring run showing no tide, and blanked a tidal day entirely once its alignment had passed |
| A9 | Popup topic rows carry the science note | Same join as A8: `topic.description` is served on the full `HotTopic`, just not on the slim `Badge` — the popup reads it from `hotTopics`, rendered with the existing `InfoTip` | Avoids widening `Badge`; the data is already on the wire. |
| A10 | Spread histogram over named in-reach locations, **without** the rating floor | New client derivation over the card's reach-gated, sky-gated slot pool *before* the rating gate (a pool `buildWindowCards` must now expose alongside `spots`) | Reach is per-user (Rule 4) so this cannot be served on the shared payload; it is a count of places-to-go, the statement the lens readout already makes (Rule 5). Tooltip copy: "N locations within reach — … " — never "scored". ⚠️ **Amended 2026-11-05 (reach-scoped-card-plan R1): the pool is reach-gated with the unroutable rule** — a finite tier drops a place whose drive is UNROUTABLE (no route from the origin, for a reader with a measured drive) and keeps a PENDING one; the tooltip appends `N places have no route from home` (or `from <base>` away) when the gate dropped any. ⚠️ Still the lead in every state after A27 (2026-09-29) — including "none rated yet", which keeps its `N locations within reach — ` prefix in the tooltip even though the visible row does not (space, not policy, is why the row's own text is bare) — see A27. |
| A11 | Best-reachable line: name, rating colour, region · drive · leave-by | Head of the same pool as A10 under the existing rating-then-drive ordering (`windowSpotBrowse`); its star doubles as the header's "best N★ within reach" | ⚠️ **Amended 2026-11-05 (reach-scoped-card-plan R1): an UNROUTABLE place can no longer be the head** under a finite tier, so a summit with no road cannot be "the best you could reach", and the "beyond 45 min" line never calls an unroutable place far (it says `no route from home`, or `beyond 45 min / no route` when both were removed). Same ownership argument as A10: the pool is reach-gated, reach is per-user (Rule 4), so "best *within reach*" has no servable answer on the shared payload — the same reasoning D-6 applies. This is deliberately NOT claimed as a licence: P1/P7's recorded refusals of client maxima applied to figures a served field could answer (roster-wide `bestRating`), and both rulings treat per-user reach joins as correctly client-side; Close-to-home's ranking is on record as *debt, not licence* (CLAUDE.md), and P8's licence terms ("aggregates nothing across locations") do not cover this. So: a new member of the per-user-derivation class, recorded here, with the eventual never-cached per-user endpoint (plan-panel-data-contracts §5 migration path) as its exit — see §8 O-4. The design itself demands the map, the list and the line share one pool. |
| A12 | Tide row with sparkline + facts | The existing `windowFirstRows` tide row + `WindowTideSparkline`, transplanted into the popup unchanged | Already matches the design (built from the same design family). |
| A13 | Search: accent/`&`/`saint` folding + aliases (`bait island`) | Fold improvements ported into `planSearch.js` `fold()` (client-only). Aliases: **deferred** — no alias store exists (optional backend enhancement, §8 O-3) | Cheap vs. new schema. |
| A14 | Search dropdown physically under the masthead, replacing the tick line | PlanSearch stays the shared `Modal` (focus trap, esc handling, tested), restyled and visually anchored beneath the masthead; the tick line swaps to the input affordance while open | Function over chrome; the Modal already solves focus/keyboard/scroll problems the prototype ignores. Note the anchored look presumes the masthead is on screen mid-scroll — which only M3's masthead stickiness guarantees. If the anchored look proves impossible inside Modal, M3's review decides — not silently. |
| A15 | Viewport toggle + `photocast.heat.viewport` | Not shipped (bundle says so itself); breakpoints via the existing `wf-` responsive classes + `useIsMobile` | — |
| A16 | Origin/reach persistence (bundle open question 4) | Unchanged: origin in-memory only (P7 rule — a persisted origin would outlive the day-stamped lens that framed it); reach stays day-stamped | Already litigated in P7. |
| A17 | `GLANCE` framing, beyond line, `TODAY ONLY` marker, reach auto-drop to 90 away | All exist (`planningArea.js`, strip beyond line, day-stamped reach, `AWAY_TIER_ID`) — carried over, not rebuilt. *The away drop is superseded (2026-12-30): the filter is Any every day* | — |
| A18 | Masthead status chip `● UP v2.18.12` visible to everyone | Admin-only `healthPill` stays as-is | Decided when the masthead was built; a pilot user sees no status chip. |
| A19 | Empty-scope matrix (bundle open question 5) | An origin scope with zero locations cannot arise from search (baseless/disabled regions are unpickable), but a scope whose window has no scored spots draws the existing `hatch` treatment (never an empty point set — 2026-08-19 lesson); the page-level conflict messages (M2) cover nothing-in-reach | — |
| A20 | Phone 3×2 grid in the old bundle vs. transposed day-grouped matrix in v3 | v3 wins: transposed matrix, day headers spanning the row, solo cards full-width | v3 supersedes. |
| A21 | The prose slot's unpicked state reads the window's own `lead` sentence | **No served window-level prose exists** — the bundle's `Window.lead` is fixture prose, and the codebase's `card.lead` is an unrelated *boolean* (the gold-accent lead-card flag, `windowFirstCards.js`). The unpicked slot renders the **top region's** served prose instead — gloss headline/detail, `summary` fallback, the explicit null path `WindowRegionBand` already has — **labelled with that region's name**, never presented as whole-window prose. The slot keeps its fixed min-height in every state, including null | Degrade is silence, never synthesis (Rule 6). The window's verdict IS its top region's, so the top region's gloss is the honest nearest-served prose. True window-level lead prose is §8 O-5 (optional backend), not a blocker. |
| A22 | (M3's review, on A14) The search dropdown replaces the tick line | **Kept anchored. ⚠️ RESOLVED AT M5 — read the last paragraph of this cell first, because the two before it record the state M5 replaced.** The panel is positioned exactly over `.wf-tick` and covers it — `Modal` is `z-50` and `.wf-mast` is 45, so the covering is what the stacking order already does and nothing has to be hidden underneath. Two consequences are accepted rather than fixed: over an open window popup there are **two `aria-modal` dialogs**, and the lower one is not marked inert (the shared `Modal` has no containment by settled decision, and M5 owns that adjudication); and the panel's square top corners meet the light rule's 2px-radius bottom corners rather than a straight border, leaving a 2px sliver of gradient at each junction. What IS fixed is the focus consequence — the three controls the panel covers leave the tab order while it is open (`searchOpen`), because WCAG 2.4.11 is a real failure where the centred box this replaced only dimmed them. **⚠️ M5's ruling, and it went both ways.** The two-modal state is no longer accepted: `Modal` takes a `stacked` opt-in, and a covered layer goes `inert` and drops `aria-modal`, so exactly one element on the page claims to be the modal (measured before: a Tab walk out of the topmost sheet reached the masthead's search button on press 17 and was inside the popup underneath by press 34). And the THIRD layer is refused outright rather than ordered — search over a sheet over the popup was reachable only through the masthead button, which was bypassing the guard the `/` shortcut had carried since M3, and it rendered broken: every `Modal` is `fixed inset-0 z-50`, so paint order is DOM order and the sheet painted its scrim and its whole card over the search panel. The supported stack is two deep: search over the popup, or a sheet over the popup, never both. The `escapeEnabled` predicate and the `stacked` one are the same predicate for that reason, derived once in each dialog so they cannot come apart | A14 required M3's review to decide this rather than let it pass silently. Anchoring is what the design asks for and what makes the box read as chrome rather than as a card floating over a dialog; the alternative (a centred box over the popup) loses that for no accessibility gain, since the two-modal problem is identical either way. |
| A24 | (M4) The sheet's lead block is a kicker over a paragraph of the best window's prose | **The kicker alone.** The gold wash and the mono uppercase treatment are built; the second line is not | The best row arrives EXPANDED directly beneath it, so the paragraph would be the same sentence twice about 200px apart — and quality-said-four-times is the disease §9.3 names as what this redesign cures. P8 recorded the same refusal when it built the line. |
| A25 | (M4) Location-sheet rows at 2★ or below get `opacity: .62` on the row | `opacity: .8` on the row's TEXT children only, and never on the row the sheet leads with | Measured. `.62` puts the row's own 10px departure line at 3.40:1, a straight 1.4.3 failure on the line a reader acts on; `.8` is 4.80 at rest and 4.63 under `:hover`. The rating chip and the date box are excluded because each carries its own background, so dimming the group converges ink onto plate (2★ chip 4.15:1, weekday 3.20:1) — and the chip is the QUALITY signal, which CLAUDE.md is explicit is never dimmed by another channel. The best row is excluded because it arrives expanded under a gold border and a `◎ best here` tag: three treatments arguing on one row is not a signal, and it is also this rule's tightest measured point (4.38:1). |
| A23 | Location result chips read `4 DAYS` | `Next few days` | The sheet it opens derives its own span and prints it — six rendered events fall across **three** days whenever today still has both its windows ahead — so a fixed `4` in the chip would be a number nobody measured sitting beside the same number measured. Rule 5's family. ⚠️ **This cell said `Windows here` until 2026-09-08, and the code has read `Next few days` since the row was written** — the reasoning survived into `planSearch.js`'s comment verbatim while the string moved on, so a reader checking the chip against this row found neither the bundle's answer nor the code's. Corrected by the audit of `docs/design/plan-matrix/README.md`; the same audit found the window chip reads `Open`, not the bundle's `OPEN WINDOW`. |
| A27 | **Superseded 2026-12-02, `strip-back-plan.md` SB1: the Spread row left the card (`buildSpread` / `hasSpreadSample` stay for the Map's `· N rated`).** *(2026-09-29, spread minimum-sample; amended 2026-09-29 after adversarial review)* The spread histogram draws five bars for any pool, however few of it are rated | Bars are drawn only when `rated >= 5` **and** `rated >= total · 0.5` (`hasSpreadSample`/`spreadRowState`, `utils/windowFirstSpread.js`, both constants actually read — not one hard-coded and the other decorative). Below that gate the row prints text instead: `none rated yet` when nothing is rated, otherwise the COMPACT `N/M rated` (never "N of M rated" — measured against the real card grid at 320/375/640px: "124 of 253 rated" is 96px at a 10px type against an 88.3px value column at 320px, still over, where the compact form fits at 78px; the row is also `font-size: 10px` and `white-space: nowrap` for the same reason, never a second line). ⚠️ **The row's compact text is a VISUAL fix and must never reach the accessible name** — a screen reader voices "1/4" as a fraction or a date-like string, not as the two counts it visually is, so `spreadRowState` returns TWO strings for the partial state: `text` (compact, the row) and `spoken` (worded, `N of M rated`, the card's own spoken sentence), equal only for "none rated yet", which carries no count to mis-voice. The tooltip is a third, fuller sentence again, built independently. An EMPTY pool is not a gate failure and keeps the pre-existing five-hairline picture and the two original tooltip sentences unchanged — there is no sample to distrust, only nothing to show. One rated 4★ location in a 31-place pool had drawn a full-height bar and read as "this sunrise looks good" — a picture drawn from too small a sample is not a picture, it is noise with a shape. The coverage half mirrors `ConfidenceDeriver`'s own thin-coverage rule on the backend (fewer than half the roster scored downgrades confidence), asked of the client's own pool rather than imported from the server — **the two gates measure different populations (this one the reach-gated pool one reader sees, the backend one the region's whole roster) and can disagree on the same card**; if a served minimum-sample rule, or the O-4 per-user endpoint below, ever answers this question server-side, the served answer wins and these client thresholds are retired, the same exit every other member of this reach-scoped class already names | ⚠️ **`N/M rated` is a deliberate, narrow exception to rule 5's ban on "N of M scored".** Rule 5 bans a count of our own data presented as a fact about the sky; here the count is a disclosure that the PICTURE is missing, shown **instead of** a picture rather than beside one, and "rated" (never "scored") is the word rule 5's own family already uses in the remainder clause — ⚠️ **though the card is not internally consistent about that word**: the Spread row says "rated", but the Best row and the footer's unscored-plate note still say "scored"/"not scored" (`bestReachLine`'s "not scored yet", `wf-heat-unscored-note`'s "unshaded — not scored") — a pre-existing inconsistency this phase found and left alone rather than rewording two other surfaces as a side effect of this one. Licensed for this one slot, on this date, for this reason — not a reopening of rule 5 generally. **This is a NAMED member of the Backend-heavy bullet's reach-scoped client-derivation class** (CLAUDE.md), the same class `card.tideFit` belongs to — it decides which of three already-true facts about the pool to show by reading two thresholds against the pool's own counts, which is a derivation over reach-gated, per-user data with no servable answer on the shared payload, not a passive "read" the way `card.bestReach.rating` is. The unrated remainder also gets a sixth, hatched bar once bars ARE drawn (never a ramp colour — the map's own unscored-plate hatch means "nothing was scored here", and 1★ means "scored, and poorly"), on the same scale as the five bands so it is comparable rather than merely adjacent, 7px wide (wider than a rated band's 5px) with its own taller 4px floor (`SPREAD_UNRATED_BAR_MIN_PX`, taller than a band's 2px), to the LEFT of 1★ with a wider gap than the 2px between bands (under-reporting is this project's safe direction; a tall bar at the reading's right edge reads as good news at a glance). ⚠️ **The hatch's angle had to be corrected from the first cut**: CSS `repeating-linear-gradient(45deg, …)` draws "\" (top-left to bottom-right), while the map's own canvas hatch (`heatField.js`'s `moveTo(x, h)` → `lineTo(x + h, 0)`, canvas y=0 at the top) draws "/" (bottom-left to top-right) — confirmed by rendering both side by side rather than reasoned from the angle convention alone. `-45deg` is the form that matches. See `changelog.d/20260929-spread-minimum-sample-and-unrated-hatch.md` and its follow-up entry. ⚠️ **Amended 2026-10-15 by A28**: the row gained a pool label and per-bar counts, every bar is now 7px, and the hatched bar's wider gap moved to its column — the gate, the text state and the sixth bar's meaning are unchanged. |
| A28 | **Superseded 2026-12-02, `strip-back-plan.md` SB1: the Spread row left the card (`buildSpread` / `hasSpreadSample` stay for the Map's `· N rated`).** *(2026-10-15, Spread row pool label and visible counts — `docs/engineering/spread-row-plan.md`, S0–S2 #1180–#1182, S3 the docs sweep)* The spread histogram says neither WHICH pool it counted over nor HOW MANY places sit in each band — the reach tier is in the lens bar, three cards away, and the counts live in the hover `title` | The row names its pool on a **second label line** under "Spread" — `(within 45m)` / `(within 1h30)` / `(within 2h30)` / `(any drive)` — and prints a **count under every bar**, the hatched unrated bar's included, in the existing dark well (A27's). The compact tier words are DERIVED, never a table: `REACH_TIERS[].shortLabel` from `formatDriveDurationCompact(limitMinutes)`, so a retuned tier cannot strand the label. `spreadQualifier` is **silent** under a finite tier when the pool-wide `facts.withinReach` (`poolWithinReach`, or `card.reachMeasured` for an empty pool) is false — one unmeasured drive anywhere in the pool (a PENDING place still counts as unmeasured since 2026-11-05; an UNROUTABLE one has already been dropped from the pool by a measured finite tier) — because an unknown drive passes every tier (§2.5 rule 1) and the label would otherwise claim a gate over places it never measured; "(any drive)" claims no gate and is always drawn. Counts: `formatSpreadCount` (`< 1000` raw, then `1.2k`, tenths rounded half-up in integers; whole `k` from 9950), one column width per STRIP (`--cw`, `spreadCountLayoutAcross` over each drawn card's `spreadCountLayout`: the longest printed count on any card, all six columns, hatched included, × 5.2px, clamped 9–17px; spread-row-plan.md §4 #15, 2026-10-17 — it was per card) and the type drops to 7.5px (`.sm`) at four characters. The row is now a **wrapper spanning both grid columns** (`.wf-hc-sprow`), so the longer label cannot widen the `auto` column the rating pill sits in; below a **205px card content width** — eight of the ten measured shell geometries, including every measured phone and tablet width and a docked Ask panel — it **stacks** (label line, then the histogram right-aligned on its own line) by `@container wf-card`, a rule on the CARD not the content, so neighbours in one grid row make the same decision and their Best rows stay aligned. Below A27's gate the label line is drawn over the `N/M rated` text too. The **spoken sentence** gains both facts: `spokenPoolPhrase` names the tier in the lens bar's own long words ("7 locations within 45 min", "7 locations, any drive", "no locations within 45 min" for an empty pool) and `spreadBandsSpoken` adds the NON-ZERO bands, highest first ("2 at 5 stars, 3 at 3 stars") in bars mode only; the Best row's words stay in the sentence verbatim (SC 2.5.3), and below the gate only the pool clause moves. The **tooltip is unchanged** — it keeps "within reach" and all five bands | ⚠️ **Filter/map/select over the A10 pool — the already-licensed class — and NOT a new member of the Backend-heavy bullet's reach-scoped list (CLAUDE.md), which already names A27's gate**: every helper reads the A10 pool, the card's own `facts.withinReach` and the lens's own tiers, and decides no verdict, rating or pick; the qualifier's silence is that existing predicate read back, not a second reach rule. **Rule 5 is not reopened**: the printed counts are *places within reach by rating* — the tooltip's own statement made visible — never "N of M scored". Deliberate departures from the design bundle, each recorded in the plan's §4: the well and the sixth hatched bar and the gate are kept (A27); the label is silent for an unmeasured pool (#4); the tooltip keeps "within reach" while speech names the tier (#8; the grid is `aria-hidden`); the stacked state exists because this grid is 112–169px wide at eight of ten measured geometries, not the spec's 177px (#10); under `.sm` the well's side padding and 2px of the hatched gap are given back so a `1.2k` card clips 2px, not 10, at 320px (#11). ⚠️ **A27's bar dimensions are amended**: every bar is now 7px (the hatched bar was the only 7px one, a rated band 5px), and the hatched bar's wider gap is carried by its COLUMN (`.wf-hc-hb-unrated`), not the bar. Measured in headless Chromium against the real compiled CSS at ten shell geometries (plan §7); secondary ink on the well is 7.14:1 at 9px and at 7.5px, so a zero count is quietened by weight (400), never by the muted token (3.55:1). See `changelog.d/20261015-spread-row-s2-counts-and-label.md`. |

---

## 5. Data mapping — every v3 surface element to its source

**Nothing in this table requires new backend work.** "pool" = the card's origin-scoped,
sky-gated, reach-gated spot list *without* the rating floor (new in M1, see A10); "gated pool"
= pool with the rating floor applied (today's `card.spots`).

| Surface element | Source |
|---|---|
| Day columns / matrix shape | `DailyBriefingResponse.renderedEvents` (≤6, chronological, past-dropped server-side) grouped by UK date; away days from `buildPaneItems` |
| Empty cell "this morning has gone" | First rendered day missing its SUNRISE — that event elapsed (server dropped it) |
| Empty cell "past the end of the forecast" | Last rendered day missing its SUNSET — beyond the 6-event render cap |
| Card sun word / time / date tile | `heatStripCards` descriptors (date, targetType, dow, time) |
| Thumbnail | `heatField.drawGeo` — existing dials (grid 4, radius max(10, w×0.155), blur 2.4), aspect clamp changes 0.85–1.22 → **0.78–1.0**, per-card width measure, `conf` from tier `fillScale`, `fit` from `scopeSpots`; hatch when `card.bestRating` is null |
| Verdict word + tint | `card.verdict` / `card.verdictLabel` (served) |
| Spread histogram | Client count of `claudeRating` per band over the pool |
| Best-reachable line | Pool head under rating-then-drive; drive from `effectiveReachById`; leave-by from `utils/leaveBy.js`; "nothing in reach" when pool empty |
| Topics on card | `card.allBadges` sorted by `rarityRank`, scope-filtered per A8; channel colours from the existing `CHANNEL` map |
| `BEST BET` / `ALSO GOOD` legends | `card.pick.kind` (served BEST/ALSO) |
| Change line | `utils/movement.js` over served `meanRatingDelta` (unchanged) |
| Beyond line | `planningArea.beyondRegions` (unchanged, home-origin only) |
| Legend footer | `RAMP_GRADIENT` from `RAMP_STOPS` (exists) + copy |
| Conflict messages (page-level) | New derivation over all cards' pools + lens state (the per-card `lensEmpty` ladder logic, lifted to page scope) |
| Popup header title/date/time | Card descriptor |
| Popup verdict / pick badges / topic pills | Served card fields, as above |
| Popup "best N★ within reach" | Pool head's rating (same value the best-reach line shows) |
| Popup confidence | Served tier via `confidenceUtils` (A2) |
| Popup movement | `card.movement` + `movement.js` wording |
| Big field | `WindowRowFieldMap` — existing kernel dials (grid 6, radius max(20, w×0.072), blur 3.6), aspect clamp → 0.88–1.34 desktop / 0.5–0.95 phone, region focus via existing centroid pick |
| Location chips on field | Gated pool, focused-region-first then rating-then-drive, cap 8 (phone 6), greedy no-overlap placement, drop-don't-overlap; DOM spans (never canvas text); click → location sheet (M4) |
| Region cards (rail) | `BriefingRegion` per event summary: `verdictLabel` in the band colour, `bestRating`, in-reach count = region slots ∩ pool, else `min` region drive from `effectiveReachById` as "Nh away"; `All N regions` peer cell as the clear (all existing `WindowRegionRail` inputs) |
| Prose slot (unpicked) | Top region's gloss/`summary`/null-path, labelled with the region's name (A21 — `card.lead` is a boolean, NOT prose; there is no served window-level prose) |
| Prose slot (picked) | Region `glossHeadline`/`glossDetail` → `summary` fallback → explicit null path (existing `WindowRegionBand` logic) + `meanRatingDelta` chip + "N of its locations below" from the gated pool |
| Topic rows | Badge ∪ `hotTopics` join per A8's two rules (eventType/date bucketing incl. the NIGHT date+1 case; type-keyed scope exemption): name, `detail`, facts, `description` behind the `i` (InfoTip), scope note for region-scoped topics only, `safetyNote` ungated |
| Tide row | Existing `windowFirstRows` tide row + `WindowTideSparkline` (served `BriefingWindowTide`: curve, windowPosition/Level, nearest extreme, range, anomaly, `at <location>` caveat) |
| Ranked locations strip | `WindowSpotStrip` over the gated pool (existing order); snap-strip sizing 3.5 / 2.6 / 76%; "See all N →" → `WindowSpotSheet` |
| Popup footer | `spotOrderStatement` + active-filter chip (lens state) + see-all |
| Masthead times | `GET /api/user/settings/light` via `MastheadLight` (204 = postcode nudge; failure ≠ 204) |
| Origin label | `origin` descriptor (`{id, name, baseName}`) or `homePlace` from settings |
| Search rows | `planSearch.buildSearchGroups` (windows/regions/locations) + new best-figure column: window rows read the card's pool head; location rows read that location's best window from `sheetScoreIndex`-style id-first rows |
| Location sheet rows | `buildLocationSheet` (existing): per-window rating + `summary` prose from id-first score rows, location's own region confidence, origin-aware drive/leave-by |

---

## 6. Phases

Every phase: **build → `npm run lint && npm test && npm audit --audit-level=high && npm run
build` → adversarial review of the diff (six-lens shape from `ui-work-review-cadence`) → fix →
browser-verify (§9) → commit** (with CHANGELOG + this doc's Status row).

### M1 — The matrix (strip becomes the plan; the list stays, for now)

Replace `WindowFirstHeatStrip`'s single row with the day×event matrix and grow the card
anatomy. **Card click keeps today's behaviour** (open + scroll to the list row below) so the
phase ships without the popup.

Tasks:
1. `utils/windowFirstMatrix.js` (new): group `heatStripCards` + away pane items by UK date →
   `{days: [{date, dow, dn, today, am: card|null, pm: card|null, away}], columns}`. Empty-cell
   classification per §5. Unit-test the grid maths exhaustively: 6 events over 4 days; a
   forecast starting at sunrise (no leading hole); an away day mid-span; a single-window final
   day; zero rendered events.
2. `utils/windowFirstSpread.js` (new): star-band counts over the pool. The tooltip's leading
   `N` is the **pool size** (in-reach places, rated or not — the prototype's `p.length`),
   never the sum of the bars; when unrated in-reach spots exist the tooltip names the
   remainder explicitly (`… · 2 not yet rated`) rather than leaving `N > Σbars`
   undisclosed. `title` copy per Rule 5 — places to go, never "scored". ⚠️ Still true after
   A27 (2026-09-29): the tooltip keeps this shape in every state, including below the
   minimum-sample gate, where the pool size still leads and the remainder is still named
   (`unratedPhrase`) — only the VISIBLE ROW switches to a bare, unprefixed short form there,
   for width, not for a change of this rule. See A27.
3. `windowFirstCards.js`: expose the **pool** (reach-gated, pre-rating-floor) beside `spots`,
   and the pool head as `bestReach` (name, locationId, rating, regionName, driveMinutes).
   Reuse the existing ordering comparator — do not write a second one.
4. Rework `WindowFirstHeatStrip.jsx` → the matrix component (keep the file/testids where
   practical; rename only if the review prefers it): CSS grid with explicit placement
   (`--c`/`--r` custom props), day-header tiles + hairline rules, dashed empty cells, away
   cells as divs, card face per the bundle README §"Window card" (sun word, canvas, 4-row
   value grid, topics row with reserved height, verdict tint classes `vg/vm/vp`, pick
   legends riding the border, open state). Aspect clamp 0.78–1.0; **per-card width
   measurement** (a solo phone card is twice a paired one — the single-well measurement the
   strip uses today is no longer valid).
5. Phone transpose: 2-col grid, day headers spanning, `.solo` full-width, empty cells
   `display:none` on phone.
6. Carry over unchanged: legend footer, change line, beyond line, hatch-for-unscored, the
   visually-hidden per-card sentence (update it to include the new card facts — count what is
   rendered).
7. Tokens: new `wf-matrix-*`/tint classes in `index.css`; any new theme token into
   `@theme static`.
8. Delete in this phase (consolidation §5 — deletion lands with the phase that makes it
   dead): the old one-row strip layout, the per-card movement chip (the change line and popup
   header carry movement now — bundle note "the per-card delta earned nothing").

Tests: matrix util (above); card face — verdict word from served label only (mutate: a
client threshold cannot exist); spread histogram band edges (0/1/many per band, canopy
excluded, floor **not** applied — member+non-member is not enough, hold the other axis
constant and sit fixtures on each edge) plus a fixture with unrated in-reach spots pinning
the tooltip's `N` to pool length, not `Σbars`; best-reach = strip pool head identity (one
comparator); topic scope filter (A8): a region-scoped topic (e.g. king tide) drops when the
intersection empties, and a whole-sky topic (aurora, with its **populated** served regions
list) survives any origin scope; pick legends render only served picks; away cell is a div;
empty-cell copy both kinds; accname sentence counts.

Browser-verify: desktop/iPad/phone widths, solo-card width, tint alphas, border legends
(`background: inherit` over the tint), today-column accent, canvas redraw on resize and
`document.fonts.ready`.

### M2 — The window popup (the list dies)

Move the open-row internals into a dialog; delete the list.

Tasks:
1. `components/WindowSheetDialog.jsx` (new, on shared `Modal`): header (date box, title,
   time, verdict badge, pick badge, topic pills, second line per A2/A3/A5, `‹ n/6 ›` nav +
   esc), body two-column ≥ tablet (field left, region cards + prose right), then topic rows,
   tide row, spot strip, footer. Full-screen on phone. State in the shell: `openWindowKey`,
   `focusedRegion` (reset on window change), scroll position preserved under the scrim.
2. Transplant, don't rewrite: `WindowRowFieldMap` (aspect clamp → 0.88–1.34 / phone
   0.5–0.95), `WindowRegionRail` (restyled to the v3 card grid; the "Nh away" figure is an
   **existing** rail input — `buildRegionRows` already derives the per-region min drive from
   `spot.driveMinutes` as `awayLabel` and `metaLine` renders it when reach empties a region,
   the same conditionality the v3 design specifies — the delta is presentation only, and per
   Rule 13 no sibling min-drive derivation is added), `WindowRegionBand` → the
   always-rendered prose slot (fixed min-height in every state; unpicked = top region's
   gloss/`summary`/null-path labelled with the region's name per **A21**; picked = that
   region's existing gloss/summary/null-path + delta chip + below-count),
   `WindowAttributeRow`'s tide row, `WindowSpotStrip` (snap sizing).
3. Location chips on the field (new layer in `WindowRowFieldMap` or a sibling): greedy
   placement per §5, measured DOM spans, flip-left when right side clips, drop when nothing
   fits, `title` = region · drive · leave-by. Click opens the location sheet — wired in M4;
   until then chips render as non-interactive spans (Rule 14's div-not-button remedy).
   D-3/D-4 are resolved (yes to both), so the "land M2 and M4 together" option is open at
   the implementer's discretion if an inert interim state proves unacceptable in review.
4. Topic rows: new `WindowTopicRows.jsx` implementing A8's two rules exactly (eventType/date
   bucketing including NIGHT → date+1 SUNRISE; type-keyed scope exemption); science
   `InfoTip` from `topic.description`; scope note for region-scoped topics only;
   `safetyNote` never blurred.
5. Keyboard: `←`/`→` step windows while open (not while search or a stacked sheet is open).
   Esc closes **topmost first, one layer per press**: search (its own Modal esc handling,
   A14) → any sheet stacked over the popup (`WindowSpotSheet` via "See all", this phase;
   `LocationFourDaySheet` from M4) → the popup itself — the bundle README's "Esc closes
   search → then the location sheet → then the window popup". M4 task 2 cites this ordering
   rather than restating it. Focus trap and focus-return via Modal.
6. Conflict/empty states, two scopes: **page-level** — `utils/planConflicts.js` (new) —
   nothing-in-reach (names scope count + nearest + widen action) and floor-shut (names
   ceiling + where + two actions), rendered above the matrix, actions driving the existing
   lens setters; **per-window** — when the open popup's gated pool is empty, the spot-strip
   slot renders the filter-naming quiet sentence (prototype: "Nothing at `<floor>` within
   `<reach>`[ in `<Region>`] for this window."), with the region clause present exactly when
   a region focus did the emptying — the page-level messages cannot cover this, because a
   single window (or a focused region) can be empty while the plan as a whole is not.
7. Deletions: the paneItems card **list rendering** (`WindowFirstWindowCard` as a list row,
   `WindowAwayRow`, `WindowRowRegionLayer` lazy inline mount — the `buildPaneItems`
   derivation itself survives as matrix + promoted-strip input), Order control end-to-end
   (`usePlanOrder`, `windowFirstOrder.js`, lens segment, order note), per-card `lensEmpty`
   ladder (its plan-wide job moves to the page-level conflicts; its per-window job moves to
   the popup's quiet sentence — both replacements land in this phase),
   `WindowSpotPeek`/`useSpotPeek` if the popup makes hover-peek redundant (review call).
   Their tests go with them; salvage assertions that still describe popup behaviour into the
   new suites.
8. `WindowPickDialog` / `revealWindow` / promoted-strip "Go to" now target the popup (open
   dialog) instead of scroll-to-row. Remove (or redefine) the promoted strip's `adjacent`
   suppression in the same commit: its rationale — a control that scrolls to the element
   directly beneath it has no visible effect — is scroll-specific, and left in place it
   hides the Go-to control for first-window promoted topics for as long as the strip
   survives (D-1).

Tests: dialog semantics (role, accname, focus trap, esc order incl. a stacked
`WindowSpotSheet`, arrow nav incl. wrap and guard-while-search-open); prose slot never moves
(same node; picked, unpicked-with-gloss, and unpicked-null states all asserted at the same
min-height); region pick repaints (focus prop) + filters strip + swaps prose and **nothing
else re-orders**; chips ⊆ gated pool (the map can never name an excluded spot — pin by
identity with the strip fixture); topic-row join: a NIGHT topic (aurora) dated D joins its
badge on D+1's SUNRISE popup (science `i` present), a region-scoped topic drops on an empty
scope intersection, a whole-sky topic with populated regions survives an away origin, and
the degrade path (badge with no matching hotTopic → row renders from badge fields alone, no
science `i`); conflict messages: each rule's edges + actions actually move the lens; the
per-window quiet sentence in both variants (lens-emptied vs region-focus-emptied); deletion
tests: Order gone from the bar, list gone, `revealWindow` opens dialog, promoted-strip Go-to
visible for a first-window topic.

### M3 — The tick line (origin + search into the masthead)

1. Masthead row: split `MastheadLight` (v2-only component) into rule + a tick line that
   composes: origin button (home/away label + pin SVGs + away tint), home button (away
   only), search affordance (`⌕` + `/` kbd chip), times right-aligned (existing LightTime
   spans; phone shows the two golden only). The three MastheadLight states (unlit / postcode
   nudge / lit) survive intact — the nudge moves into the origin button's empty-state label.
2. Stickiness (the design's chrome model, currently unported): the v2 masthead becomes
   `position: sticky` (design z-index 45) — a deliberate change to the shell's documented
   stick invariant, so the `index.css` comment that says "position: sticky here and nowhere
   above it" (near the `.wf-lens` rules) is updated **in the same commit**; the lens re-bases
   from `top: 0` to a runtime-measured masthead height (a `--wf-mast-h` custom property
   written by the shell — the `--wf-lens-reserve` measuring precedent); and the lens gains
   the stuck treatment (`box-shadow 0 12px 26px rgba(0,0,0,.5)` + raised border, `.18s`,
   driven by an IntersectionObserver on a 1px sentinel, per the bundle README) — or its
   omission is recorded as a new §4 row, not left silent. `useLensReserve`'s measurement must
   keep including whatever sits above the cards.
3. Search open: tick line swaps to the input; PlanSearch anchored under the masthead (A14);
   `/` shortcut unchanged.
4. Search anatomy: glyph column, `<mark>` highlighting, sub-line (region · drive ·
   `outside your plan` where applicable), best-figure column (§5), action chips
   (`4 days` / `Plan from here` / `Planning now` / `Open window`); fold improvements (A13).
   Empty query = three windows resting group (exists); "Recent locations" stays unbuilt
   (heat-field §9.11 — no recency store).
5. Deletions: rail footer (`PlanOriginChip`, "Home not set" line, "Edit reach" link,
   forecast-age line). Relocations, not losses: "Edit reach" → the ⚙ settings path it
   already opens; forecast age → beside the change line (one age, Rule 7); "Home not set" →
   masthead empty state. The lens caption `Drive from <base>` and region lead paragraph
   (`region.glossDetail`? — **no**: no served region lead exists, heat-field §9.10 resolved
   *omit*; the section-head suffix `· <REGION>` is enough) follow the origin as today.
6. `WindowFirstShellMasthead`/`planOriginShell` test reworks; keyboard `/` guard tests;
   origin move still: re-frames thumbnails, swaps `effectiveReachById`, drops reach default
   to 90, suppresses beyond line (all pinned already — keep those suites green unedited
   where they describe unchanged behaviour).

### M4 — The location sheet, v3 (D-3/D-4 resolved: both yes — ungated)

1. Restyle `LocationFourDaySheet` to the v3 anatomy: header meta (`region · N min from
   <base>`, `outside your plan` badge), lead block (existing lead line — **no** "1 OF 6
   WINDOWS" ratio; P8 lesson 3 and Rule 5: `2 windows at 4★+` / `none at 4★+`, no
   denominator), event rows with date boxes + rating chips + leave-by line + confidence
   tier mark (not %), expandable per-row prose = the row's own `summary` (id-first score
   row), best row pre-expanded, ≤2★ rows dimmed.
2. New entry points (D-3): popup field chips and spot-strip cards open the sheet **over**
   the popup (Modal stacking; esc order per M2 task 5 — topmost first). Search entry stays.
3. Footer (D-4): `◎ Plan from <region> →` — closes the sheet *and* the popup first, then
   `setOrigin` (preserves the P8 invariant's intent: the origin never moves *under* an open
   sheet); `◍ Show on map →` → existing `onShowOnMap` overlay hatch.
4. Tests: entry from all three routes; stacked esc order; footer close-then-move sequence
   asserted as ordering, not just outcome; the sheet's existing id-first key-policy suites
   stay green unedited.

### M5 — Disposition, sweep, and the settling commit

1. Apply the resolved D-1/D-2: delete the promoted strip (`WindowFirstPromotedStrip`,
   `windowFirstPromoted.js`, their tests, and the shell's `renderedStrip`/`revealWindow`
   strip wiring — ledger entry below); confirm the doors untouched and still rendering below
   the matrix (no build work — a pinning check, not a change).
2. §6-style copy sweep over every new string (counts, denominators, two-ages, "since").
3. Accessibility pass: axe on the four surfaces, screen-reader walk of matrix → popup →
   sheet (the accname/browse-mode check the flip has been waiting for), keyboard-only
   traversal, focus-visible on the new controls. **Three things M4 hands this task by
   name.** (a) The third `aria-modal` layer is now *reachable* rather than merely
   documented — search over the location sheet over the popup, via Tab out of a
   non-trapping dialog onto the masthead's search button — which is A22's adjudication
   input and the one place M4 widened the surface it was told not to deepen. (b) The field
   chips put six or eight duplicate tab stops into the tree, named as a group but in rating
   order over a picture the reader cannot see; their 2.5.8 case rests on the **Equivalent**
   exception, whose one gap is a live region focus (it filters the strip but only orders
   the chips). (c) The drill-down sheet's own cards still open the map while the popup's
   open the sheet — one component, two destinations, and only the wording tells them
   apart.
4. Phone pass on a real device width (390px): matrix transpose, popup full-screen, sheet,
   search.
5. Performance: six taller canvases + dialog field — measure a redraw storm (resize, font
   load, origin move) against the §5 invariants; verify the `geo` chunk boundaries survived
   the component moves (no d3-geo in the entry bundle).
6. Docs: update CLAUDE.md's Plan-tab bullets (strip → matrix; stale "aurora grid columns"
   comment in `DailyBriefing.jsx:926` and dead `computeAuroraCellTier` can be cleaned in the
   v1 deletion, not here); close this doc's Status.
7. Full-page adversarial review (the ~15-agent shape) + browser verification as the final
   gate before the owner considers the flag flip.

---

## 7. Deletion ledger

| Phase | Dies | Replaced by |
|---|---|---|
| M1 | One-row strip layout; per-card movement chip | Matrix; change line + popup header |
| M2 | Card list **rendering only** (`WindowFirstWindowCard` list role, `WindowAwayRow` — the `buildPaneItems` derivation survives as matrix + promoted-strip input), accordion + `WindowRowRegionLayer` inline mount, Order control (`usePlanOrder`, `windowFirstOrder.js`, lens segment, order note), per-card `lensEmpty` (`windowLensEmpty.js`), the promoted strip's scroll-specific `adjacent` suppression | Popup dialog; page-level conflicts + per-window quiet sentence |
| M2 (as built, beyond the row above) | `WindowRegionBand` — it was the inline mount's third piece and became the prose slot (`WindowProseSlot`); the **snow row promotion** in `buildWindowRows` and the second badge list it existed to reduce (`card.badges`, `badgeKey`, `MAX_ROWS`, `WindowAttributeRow`'s snow arm, `.wf-frow-snow`); the focused region's field label and its `[data-hot]` ring | `WindowTopicRows` states each topic once, facts included; the rail cell and the prose heading name the focused region |
| M2 (kept, on a review call) | `WindowSpotPeek`/`useSpotPeek` — the popup shows this window's prose but not a spot's, so the hover peek still answers a question nothing else does. It is suppressed only by a layer stacked OVER the popup, never by the popup itself | — |
| M3 | Rail footer: `PlanOriginChip`, home-not-set line, Edit-reach link, forecast-age line | Tick line; age beside change line |
| M4 (as built — nothing dies) | Two things are *replaced in place*: the popup's spot-card and field-chip handoffs to the map (both now open the location sheet, and the map moved into that sheet's footer), and `originAction`'s reason strings (the shared thing is the verdict; each surface words its own) | The location sheet, stacked over the popup |
| M5 | (D-1, resolved) `WindowFirstPromotedStrip` + `windowFirstPromoted.js` + strip wiring in the shell | Topics on cards + popup rows |
| M5 (as built, beyond the row above) | The dead weight the strip was the last reader of: `buildPaneItems`' away payload (`label`, `note`, `windowCount`) with `awayDateLabel`, `noteFor` and the `travelRanges` parameter behind them, and `card.topRarityRank` — `BriefingWindow` still sends it and every surface that orders topics ranks the BADGES on their own `rarityRank`, so a window-level minimum kept alive beside them is a second answer waiting to disagree. `windowFirstAway.js` itself SURVIVES: one item per rendered thing in date order is the empty-state line's denominator, and a travel day has no card, so the card list cannot answer it. Also the prose slot's `N of its locations below` chip — a **deviation from §5**, measured and argued in `WindowProseSlot`'s header | The matrix cell's own away treatment (a div, never a button); the strip footer's `N of M` plus its active-filter clause, which names the region |

`WindowSpotSheet` survives (the popup's "See all"). `WindowFirstDoors`/`HotTopicStrip`/
`WindowFirstRegionalPanel` survive pending D-2. v1 components are untouched throughout.

---

## 8. Owner decisions — ALL SIX RESOLVED 2026-08-20

**All six were resolved by the owner on 2026-08-20, adopting the attached recommendations.
Nothing in M1–M5 is decision-gated any more.** The protocol below stays in force for any
*new* decision a phase surfaces: an unanswered decision blocks the work it gates — stop and
ask; a recommendation is not a default, and no review finding or convenience argument
promotes one.

- **D-1 Promoted strip — RESOLVED: delete in M5.** v3 has no strip — every topic is named on
  its card and all six cards are above the fold, so the strip's job (surfacing a coincidence
  above the fold) no longer exists. The rarity machinery (rarityRank ordering) survives on
  cards and popup rows. `WindowFirstPromotedStrip` + `windowFirstPromoted.js` + their tests
  go in M5; until then the strip runs unchanged (with M2.8's adjacency fix so its Go-to
  control works against the popup).
- **D-2 The doors — RESOLVED: keep below the matrix for this series; revisit after the
  flip.** v3 shows nothing below the legend/change/beyond lines, but `HotTopicStrip`
  (tide-run/surge charts, expanded aurora, certainty chips) and the regional panel have no
  other v2 home, and storm surge/clearance topics never become window badges (no event
  anchor) — deleting the doors would silence them on v2 entirely. No M-phase touches them.
- **D-3 Location-sheet entry points — RESOLVED: yes, adopt v3's entries** (popup field chips
  + spot-strip cards + search). This knowingly reverses the §9.9 search-only call of
  2026-08-20: the context that motivated it (spot cards opened the map) changes when the
  cards live inside a dialog. M4 is ungated.
- **D-4 `Plan from <region>` sheet footer — RESOLVED: yes, build it with close-then-move
  semantics** (M4.3: close the sheet *and* the popup, then `setOrigin`). P8's "never move
  the origin from inside an open sheet" invariant is honoured in intent — the origin never
  moves *under* an open surface.
- **D-5 Away-origin picks — RESOLVED: accept the deviation.** The served pick stays the only
  pick; an away plan may legitimately show no `BEST BET`/`ALSO GOOD` legend (A4). If away
  picks come to matter in use, O-1 (served per-region pick) is the follow-on — not scheduled.
- **D-6 Popup header average — RESOLVED: stays dropped.** A3 stands; the header keeps
  best-in-reach star, confidence tier and movement. Reopening this later means a served
  figure (Rule 1) that cannot be reach-scoped on the shared payload (Rule 4).

Optional backend enhancements (none blocks the series): **O-1** per-region pick for away
origins (D-5); **O-2** full per-day extreme list on `BriefingWindowTide` (the popup currently
shows the nearest extreme + curve, which matches the bundle); **O-3** `location_alias` store
for search aliases (A13); **O-4** a never-cached per-user endpoint for the reach-scoped
figures (spread histogram, best-reachable) — the plan-panel-data-contracts §5 migration path
and the recorded exit for the client-side derivations A10/A11 add to the per-user-debt class (**built for the HEADLINE only, 2026-11-06**: `GET /api/user/settings/reach-verdicts` recomputes each window's verdict word, mean, confidence, blanked flag, thin count and pick per drive tier server-side, `reach-scoped-card-plan.md` R2; A10, A11, A27 and the tide fit are still client-side and O-4 is still their exit);
**O-5** served window-level lead prose (e.g. a `BriefingWindow` gloss) — would upgrade the
prose slot's unpicked state from the top-region gloss (A21) to true whole-window prose.

---

## 9. Verification recipe (worked end-to-end 2026-08-20)

- `frontend/.env.local`: `VITE_API_TARGET=http://localhost:8083` (absent in a fresh worktree;
  without it every request 502s at login).
- Backend: `cd backend && ./mvnw -Plocal-dev spring-boot:run -Dspring-boot.run.profiles=local`
  (port **8083**). Detect startup by grepping the log for `Started GoldenHourApplication` —
  never by polling an endpoint (401s defeat `curl -sf`).
- Seed: `scripts/dev-seed-locations.sh` (ratings SQL verified 2026-08-20; local H2 schema is
  Hibernate-generated, so `evaluated_at`/`updated_at` are supplied explicitly). The running
  backend holds the H2 file lock — batch direct inserts as stop → RunScript → start.
- Drive times locally: insert `user_drive_time` and `region_drive_time` rows directly (ORS is
  not configured locally).
- ~~Flag: `localStorage.setItem('photocast.planLayout', JSON.stringify('v2'))` — JSON-encoded,
  the bare string silently falls back to v1.~~ **Struck 2026-08-25**: the flag and `usePlanLayout`
  are deleted (v1 retirement D0/D1) — the Plan tab is the only Plan tab, no key to set.
- Browser-pane clicks land in the **screenshot's** coordinate frame (scaled) — use
  `read_page` refs or drive the DOM via `javascript_tool`. Logs go to the session scratchpad,
  never `/tmp` (shared between worktree sessions).
- Sign in `admin` / `golden2026`. For LITE checks: no LITE account exists locally by default —
  create one via the admin UI first.

---

## 10. Risks worth watching

1. **The matrix is a bigger canvas bill than the strip** (taller thumbnails, per-card
   measurement, plus a dialog field). The §5 invariants were tuned on this kernel at these
   dial values, so risk is moderate — but M1's review must include a measured redraw, not an
   assertion.
2. **Scope-filtering badges client-side (A8)** is the one new place client logic touches
   topic *visibility*. It filters (like the lens), it does not re-derive a served judgement —
   keep the join and the filter in one util. The live hazard is the **type exemption**:
   aurora and NLC serve *populated* `regions` lists whose semantics are not eligibility
   (Bortle coverage / where-it's-clear), so an unexempted intersection test deletes aurora
   from every away plan while every naive test passes. Pin the exemption with a
   populated-regions aurora fixture under an away origin, and pin the NIGHT date+1 join with
   a morning-card fixture — those are the two branches an obvious implementation gets wrong.
3. **Deleting the list deletes surfaces tests point at.** Expect a large test-migration
   diff in M2; the discipline is salvage-by-behaviour (does the assertion describe the
   popup?) not wholesale port.
4. **Modal stacking (sheet over popup)** is new — the shared `Modal` has no current
   double-stack consumer. Prove esc order and focus-return with tests before styling.
5. **Rollback shape**: each phase is additive-then-delete inside the v2 arm; the flag is the
   page-level kill switch (v1 untouched). A phase that half-lands must revert whole — the
   matrix without its card anatomy, or the popup beside a live list, are worse than either
   end state. **Annotated 2026-08-25**: the flag and v1 are both gone
   (`docs/engineering/v1-retirement-plan.md`) — this risk applied only while the flag existed
   and has no live successor; there is no rollback switch on `main` any more.

---

## 11. What the flag flip still waits on (written at M5, the settling commit)

**§11 discharged 2026-08-25.** The flip happened and v1 itself is now fully deleted
(`docs/engineering/v1-retirement-plan.md`, D0–D4) — kept below as the historical record of what
was known and outstanding at M5, not as a live waiting list.

**Nothing in this series.** M1–M5 are landed, the deletion ledger is discharged, the suite is green,
`npm audit` is clean and axe reports zero violations on all four surfaces at 1280px and 390px. What
follows is the honest residue — stated so the owner is choosing with it in view rather than
discovering it after the flip.

⚠️ **"The suite is green" needed a change to stay true under load, and the change is worth knowing.**
An adversarial review reproduced three failures on a full parallel run that passed in isolation —
all of them `await screen.findByTestId('wf-heat-strip')`, a wait on a real `React.lazy` boundary
rather than on a fetch a test could gate, timing out at Testing Library's 1000 ms default. Twenty-five
tests across six files begin that way. `src/test/setup.js` now sets `asyncUtilTimeout: 4000`, which is
a ceiling rather than a delay (a resolved boundary still returns immediately). It is the honest fix
because there is nothing to gate on: the module either has loaded or has not. The cost is that a
genuinely never-appearing element fails after four seconds instead of one.

> **Amended 2026-09-05.** The measurement and the conclusion above both stand — the fix was the
> ceiling, not a gate — but raising it to 4000 ms without moving Vitest's 5000 ms per-test budget
> left the two incoherent: a test crossing TWO of these boundaries cannot fit two 4000 ms waits
> into 5000 ms, so it died as a bare `Test timed out in 5000ms` naming neither. `testTimeout` moved
> to 20 000 ms. A per-file `beforeAll` warm-up was also built, to gate exactly what this paragraph
> says cannot be gated; it worked, and it was deleted, because the timeout alone is necessary and
> sufficient and the warm-up alone is neither. See `frontend/vite.config.js`.

### 11a. Claims by how they were established

Three registers, and they are not interchangeable:

| register | what it covers here |
|---|---|
| **Measured in a real browser** (headless Chromium, `visibilityState: 'visible'`) | The dialog stack (`inert`, `aria-modal`, the Tab walk, focus restore); the redraw storm and the origin move; the chip geometry; axe on four surfaces × two widths; the phone transpose and full-screen popup at 390px; the LITE and no-postcode sessions; the `geo` chunk boundary |
| **Asserted in jsdom** | Every attribute-level consequence of the above — `inert` and `aria-modal` presence, the throttle's leading/trailing/coalescing behaviour under fake timers, the chip separation rule, the copy deletions. `inert` is a silent no-op in this jsdom, so its BEHAVIOUR is browser-only by construction |
| **Adversarially reviewed** | Seven prosecutor lenses over the whole v2 surface — runtime, CSS/tokens, test quality, accessibility, plan compliance, deletion completeness and copy — read-only, each with §3–§6 pasted in. Their surviving charges are folded into the phase row above and were each re-measured before being acted on; three were refuted by measurement (the search panel's *pointer* occlusion, which `inert` already prevents; the `useHeatCanvas` timer leak, which the cleanup does prevent; the `capSpots` fixture change, which was legitimate) |
| **⚠️ NOT established** | **A screen reader was never run.** The accessibility work here is the computed accessibility tree, real focus order and axe in a real browser — which is what an AT reads *from*, and is strictly more than any previous phase managed — but it is not VoiceOver, NVDA or JAWS, and browse-mode behaviour across two `aria-modal` siblings is exactly the kind of thing implementations differ on. The remedy chosen removes the ambiguity rather than relying on how it is resolved, which is why it is defensible without the walk; a real-AT pass remains the one accessibility claim this series cannot make |

### 11b. Not covered by the local verification, and why

The seeded local database has **no hot topics and no served picks**, so three card surfaces were
exercised only by their unit suites: the matrix cards' topic chips and the popup's topic rows (the
A8 join), the `BEST BET`/`ALSO GOOD` legends, and the tide row. `HotTopicStrip` behind the doors is
in the same position. These are the richest states on the page and the ones a pilot user is most
likely to meet on an interesting night.

### 11c. Standing items the flip inherits, none of them this series'

- **Two 403s per LITE session** (`GET /api/nlc/sighting`, `GET /api/aurora/status`), logged to the
  console on **both** arms — measured identically under `v1`, so this predates the series. Nothing
  visible fails; the surfaces degrade to silence.
- **The reach tier stays operable with no home postcode**, gating nothing (an unmeasured drive time
  passes every tier by design — §2.5, absence means unknown). M5 fixed the false *claim* that came
  with it (the popup's footer no longer names a tier that gated nothing) and deliberately did not
  disable the control: §6 clause 7's first half ("no control gates on data that does not exist")
  is a real question, the tier is day-stamped and starts working the moment a postcode is saved,
  and the tick line's nudge is the designed route to saving one. An owner call, not a defect.
- **`MastheadLight`'s `sr-only` scope label** announces the home place a second time inside the tick
  line's own row (once in the origin button's name, once as the times' scope). Left alone: dropping
  it would leave the times unscoped, which is worse.
- **The two reach-scoped client derivations** (spread histogram, best-reachable line) remain
  per-user debt with a named exit — §8's optional **O-4**. Recorded in CLAUDE.md's backend-heavy
  bullet as a class rather than a precedent.
- **⚠️ M5 task 3(b)'s SECOND half — the chips' duplicate tab stops — is adjudicated ACCEPTED, and
  the reason is a conflict rather than a cost.** Six to eight chips sit in the tab order naming
  places the ranked strip below names again with more detail, and the spatial meaning that justifies
  them (the canvas, the region labels) is `aria-hidden`, so a screen reader gets the same places
  twice and no way past them. The remedy that fits is a roving tabindex — one tab stop, arrows
  within — and the popup **already binds `←`/`→` to step the window**, which is the reader's primary
  navigation inside that dialog. Taking those keys for the chip layer would trade a traversal cost
  for a collision on the more important control. The proportionate alternatives, both for the owner:
  a skip control before the layer, or making the chips non-focusable again and accepting that the
  map is pointer-only (which M4's D-3 deliberately reversed). The 2.5.8 half of that hand-off IS
  resolved — see the phase row.
- **M5 task 3(c) — one component, two destinations — is adjudicated ACCEPTED.** The popup's spot
  cards open a location sheet; the same `WindowSpotCard` inside the "See all" drill-down opens the
  map. The difference is on the control itself, not inferred: `◇ The next few days here →` against
  `◍ Open on map →`, different glyph, different verb, different noun, drawn on every card. Unifying
  them would either destroy the browsing position (`openOverPopup` makes the stacked layers mutually
  exclusive, so a location sheet would REPLACE the "See all" list with no route back) or need a
  fourth `aria-modal` layer — which M4 was told not to add and which M5 has just spent its whole
  accessibility budget reducing.
- **Two accessibility residuals recorded rather than fixed, both with reasons.** (a) The spread
  histogram's per-band counts live only in a `title` on a span inside an `aria-hidden` subtree, so
  they reach nobody — the card's hidden sentence carries the pool total and the unrated remainder,
  which are the two figures a reader acts on, and adding five band counts to six accessible names
  costs every AT reader on every tab. ⚠️ **Still true after A27 (2026-09-29)**: below the
  minimum-sample gate the sentence keeps the pool total (`poolPhrase`) and, where the window is not
  already `notScored`, the row's own short text — never dropping to bars-mode's band counts, which
  a sample this small could not honestly draw anyway. See A27. (b) `PlanSearch`'s `role="status"` fires on every keystroke
  with no debounce, so typing eight characters queues eight counts over the option announcements;
  the always-mounted decision is right and the cadence is not.
- **⚠️ The lens readout is squeezed to illegibility across a ~390px band of widths, and M5 measured
  it rather than changing it.** `.wf-lens-res` carries `flex: 1 1 0; min-width: 0` so that the
  READOUT, never a control, is what gives way when the bar runs out of room — a deliberate,
  documented M2 trade ("a control the reader cannot see or reach is worse than a bar that is 92px
  tall for a while"). What that note does not record is how far it gives way. Measured at M5 in a
  browser, resting state, admin session: the string wants **416px**, and it gets 391px at 1080,
  211px at 900, 145px at 834, 111px at 800, 79px at 768 and **11px at 700** — a bare ellipsis at
  iPad-portrait-ish widths, recovering to 365px at 660 once the bar wraps. So on a tablet the page's
  ONE count statement (§4 A7) is effectively absent for sighted readers. It is not a *false* claim —
  the whole string stays in the DOM and a screen reader reads all of it — which is why this is
  reported rather than fixed: the remedy is to switch to the phone's count-only variant well above
  the phone breakpoint, and re-litigating a measured flex decision at the final gate, with no room
  left to browser-verify the alternative, is the riskier move. An owner call before the flip.
- **⚠️ The "exactly one modal" property is held route by route, and a new route can break it.** M5
  closed the three that existed — the masthead search button (refuses a third layer), the settings
  cog (closes every Plan dialog first, because `UserSettingsModal` is a sibling of the shell in
  `App` and is invisible to `stackedOverPopup`), and the pick dialog's two map handoffs (which left
  the popup live under an `aria-modal` `MapOverlay`). ⚠️ **"The three that existed" was not the
  whole list — do not read a count here as one** (corrected 2026-09-16). The tick line's postcode
  nudge (M3) opened the same settings dialog and closed nothing — Tab-reachable from the popup,
  where the tick line keeps its tab stops — and the cog's close skipped search, which is
  `searchSeed` and which the cog is Tab-reachable from. Both are closed now, with the Map tab's ⌂
  (a later route O-18 made, `map-tab-v2-plan.md` O-20): each closes through `selectTab` naming the
  tab in force, the ⌂'s through `App` reporting settings open to the shell (`settingsOpen`), and
  `App` takes its own `MapOverlay` down on the same edge. Routes into `MapOverlay` itself were never
  closed and still are not: the Regional planner door's 🗺 buttons (the shell passes `onShowOnMap`
  to the doors unwrapped) and the aurora banner open it over a live Plan dialog, and the Hot topics
  door's map links were a third until the Coming up redesign's P6 deleted that door — recorded as
  unguarded keyboard routes in `v1-retirement-plan.md` §8 item 9. Nor does anything close an
  Operations-tab admin `Modal` when settings opens over it, and a close there would lose what it
  holds. Beyond settings' own routes, nothing enforces the property structurally. The
  proportionate structural fix, named here rather than taken at the settling commit, is `inert` on
  the shell's own content root while any dialog is open: it is the same mechanism, it costs no
  focusable query, and it would also close the residual below. It does make Tab cycle inside the
  topmost dialog, which is a behaviour change to every v2 dialog and a reversal of
  `useDialogFocus`'s settled app-wide decision — hence not at the last moment.
- **Residual from that**: from an open dialog a keyboard reader can still Tab onto the page and
  activate a matrix card, which mutates a popup two layers down that is `inert` and invisible to
  their AT — plan §3 rule 14's own ban, arrived at through the non-trap rather than through a
  component. Pre-M5 it left a reachable popup; now it leaves nothing perceivable.
- **Residual from the lazy-chunk fix**: warming removes the no-live-layer window on every route that
  exists, because a chip, a spot card, a pick badge and `/` are all reachable only from an open
  popup. A reader who opens a window and clicks a chip inside the same few hundred milliseconds on a
  cold, slow connection can still reach it. The real fix is to gate `stacked` on the covering layer
  having MOUNTED rather than on the shell's intent — one extra commit on the hottest interaction on
  the page, and a new prop on three components.
- ✅ **The v1 deletion** is the next piece of work and is not part of this series. **D0–D4 done
  2026-08-25** — `docs/engineering/v1-retirement-plan.md`, D0–D3 merged to `main`, D4 built and
  reviewed pending merge (a phase cannot name its own hash — see that plan's own Phase log). ⚠️ §7 names
  `WindowFirstDoors`/`HotTopicStrip`/`WindowFirstRegionalPanel` as surviving it, and does not name
  what they pull in: `HeatmapGrid`, `TideRunRow`, `SurgeRunRow`, `CertaintyChip` and `InfoTip` are
  all v1-era components the v2 arm mounts through the doors, and a `DailyBriefing.jsx`-shaped
  deletion would sweep them. Note also that the v2 kill switch dies with v1: `PlanLayoutErrorBoundary`
  recovers by setting `PLAN_V1`, and `usePlanLayout` falls back to it in two more places, so §10's
  "the flag is a page-level kill switch" stops being true at that point. It takes with it the
  stale `DailyBriefing.jsx` aurora-grid comment, `computeAuroraCellTier`, and v1's byte-identical
  copies of the roll-up and the cell derivation.

