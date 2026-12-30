# Foldable and large-phone layout: plan

**Status:** planned 2026-12-27, revised after two adversarial reviews (22 findings, all taken). From the owner's design
hand-off "PhotoCast on iPhone Duo". No feature flags, no role gating: every reader gets it. The build starts once
parking S2 (#2750) is on `main`.

## 1. What a folding phone is to a web page

Four windows and a resize. Shape decides the layout, never the device: the Duo's Safari says it is an iPhone, so the user
agent is never read, and the Viewport Segments and Device Posture APIs are behind flags in Safari 27.1, so they are not used.
The figures are approximate; code to the ranges.

| Pose | Viewport | Layout |
|---|---|---|
| Closed | 382 × ~580 | phone, compact (§5) |
| Two apps side by side | 385 × ~590 | phone, compact |
| Open, upright | 669 × ~867 | phone, split at the fold (§3) |
| Open, sideways | 951 × ~585 | desktop panel, book (§4) |

## 2. F1: one definition of "phone layout"

**Phone layout** = narrower than 640, or portrait and narrower than 760:

- phone: `(max-width: 639px), (orientation: portrait) and (max-width: 759px)`
- not phone: `(min-width: 760px), (min-width: 640px) and (orientation: landscape)`
- tablet band (today `640–1023`): `(min-width: 760px) and (max-width: 1023px), (min-width: 640px) and (max-width: 1023px) and (orientation: landscape)`

**Where it is written today** (counted at #2750's head, tests aside):

| Form | Count | Becomes |
|---|---|---|
| `useIsMobile` | 1 | the exported constant `PHONE_QUERY` in `utils/phoneLayout.js`; the hook keeps its name |
| Literal queries in `PlanSearch.jsx:74`, `useAskSurface.js:3` | 2 | the same constants |
| `@media` in `index.css` and `map.css` | 55 (38 and 17; the tablet band is two of them) | the compound query written out |
| Tailwind `max-[639px]:` | 317 | `phone:` |
| Tailwind `sm:`, `max-sm:`, `min-[640px]:` (`DayCalendar.jsx:424`), and the `@apply … sm:text-sm` at `index.css:986` | 21 (8 `sm:` sites outside comments, 4 `max-sm:`, 6 `min-[640px]:`, plus those in two comments) | `not-phone:` and `phone:` |

The hand-off counted only the first three rows. Without the rest, Operations in the 640–759 upright band would get the
phone's navigation (it follows the hook) with desktop padding and small targets.

**Two variants, in block form** (tested against Tailwind 4.3.5): `@custom-variant phone { @media <phone> { @slot; } }` and
`@custom-variant not-phone { @media <not phone> { @slot; } }`. ⚠️ The shorthand form splits at the query's comma and emits
broken CSS with only a warning, and the automatic `not-phone:` emits nothing. `map.css` needs no definition of its own.

**Written out, not `@custom-media`.** It resolves only in Tailwind's optimising pass, which `vite dev` does not run.

**Variant order.** Custom variants sort after `lg:`, `max-[…]`, `@min-[…]` and `pointer-coarse:`, so a swap can change which
rule wins. Known cases:

- `BrandLockup.jsx:49`: `text-[25px] phone:text-[21px] lg:text-[28px]`, or the wordmark drops from 28 to 25px at 1280.
- `runs/day/DayRunList.jsx:13`: the grid is stacked, `phone:@max-[600px]:`, or rows wrap in the new band. *Changed from the
  plan's `@max-[599px]:` in the build:* unstacked it would also narrow a desktop list column under 600px, and `@max-[599px]`
  compiles to `width < 599px`, which misses a 599px container. The gap stays `phone:` (no container gap competes).

A test fails when one class list sets the same property under `not-phone:` and `md:`/`lg:`, or under `phone:` and a container
variant.

**Surfaces that assumed a narrow phone.** The plan page keeps its `max-width: 560px` at 669 and floats: its phone rule needs
`max-width: none`. *In the build this is limited to upright 640 to 759 wide (`UPRIGHT_WIDE_PHONE_QUERY`): in the phone
rule it would also have widened the page on existing windows 561 to 639 wide, which floated already and must not change.*
Look at every surface that fills the screen on a phone at 669 and 744: sheets, Settings, dialogs, Ask, Find.

**Guard** (`phoneLayout.guard.test.js`): reads `src/**/*.{css,js,jsx}` outside `src/test`, comments stripped, and fails on any
639/640 media condition, `max-[639px]:`, `min-[640px]:`, `sm:` or `max-sm:` that is not one of the strings above. Container
forms (`@min-[640px]:`, `@max-[640px]:`) are right and exempt. It compiles one utility of each variant and checks its query
against `PHONE_QUERY`. Show it failing on each form.

**Hook audit** (F1, all 24 callers). "Layout" means the phone layout; "narrow" means the code wants a small width.
None needed changing: a "narrow" caller only draws its compact form in the new band, which is acceptable.

| Caller | Means | Why |
|---|---|---|
| `WindowFirstShell` | layout | masthead, Ask, strip and lens choices |
| `MapView` | layout | sheet instead of docked panel, peek bar, no legend bar or toolbar |
| `map/WindowControl` | layout | phone menu, no fit-to-frame |
| `map/FiltersPopover` | layout | bottom sheet instead of popover |
| `map/RegionsJump` | layout | bottom sheet instead of popover |
| `map/MapWarningChips` | layout | the phone's collapsed warning box |
| `WindowFirstLensBar` | layout | two disclosure buttons |
| `WindowFirstHeatStrip` | layout | one day per row, its own quiet fold |
| `shared/FavouriteToggle` | layout | the word is read, not drawn, on a phone's place rows |
| `shared/UndoToast` | layout | sits above the peek bar and the place sheet |
| `subregions/SubRegionSettingsSection` | layout | picker as a bottom sheet |
| `subregions/SubRegionToast` | layout | bottom instead of top |
| `UserSettingsModal` | layout | an inset card, not full screen |
| `AuroraBanner` | layout | strip only, no expand toggle |
| `LiteAuroraBanner` | layout | the wrapped strip and upsell sheet |
| `ManageView` | layout | phone navigation |
| `UserManagementView` | layout | a back bar instead of a split |
| `data/DataSplitLayout` | layout | full-page panel, focus moves and scroll restore |
| `runs/JobRunPanel` | layout | the layout's back bar replaces its own |
| `scheduler/day/DayPicture` | narrow | wider scrolling picture, compact rows |
| `runs/day/DayStrip` | narrow | wider scrolling timeline |
| `runs/timing/SlowerScatter` | narrow | larger touch dots |
| `runs/cost/DailySpendChart` | narrow | short header |
| `skyeval/AccuracyChart` | narrow | fewer range options |

**Tests to change.** `src/test/askViewport.js` becomes the one shared helper: given a width and height it answers
`orientation` too. Mocks that match the exact old string fall silently to desktop (`WindowFirstLensBar`, `…LensBarVerdict`,
`…LensPastWeek`, `…LensBarMixes`, `PlanSearch`), and `WindowFirstShellMapList` (`includes('639')`) and
`mapMobileCompactCascade` keep passing without testing the new half: all move to the helper. About nine CSS-text tests and
80 class assertions change with the strings.

**First-load budget.** A mechanical F1 leaves 272 B under the stylesheet ceiling. So F1 also moves the plan page's own rules
(`.wf-trip-page` and the page-only `.wf-plan-*`, not the strip or the ticks) into a stylesheet its lazy chunk imports, with the
same kind of boundary guard as `map.css`. F2 to F4 put their shape rules in `map.css` or that sheet, and add nothing to `index.css`
beyond the two fold properties. Target after F1: at least 700 B spare.

**Accepted:** an iPad mini upright (744 wide) gets the phone layout; so does a tall desktop window between 640 and 759 wide.
Everything else is unchanged: before-and-after pictures at 390, 638, 768 upright, 700 × 500 and 1280 for This week, the map with
a place open, Settings and two Operations screens. At exactly 639 today the hook says phone and the utilities do not; that is
fixed, so 639 differs.

## 3. F2: open upright, split at the fold

Phone layout, portrait and at least 600 wide: the sheet's **first view is exactly the lower half of the window**. Its top
edge is at `--fold-y`.

- `--fold-x` and `--fold-y` are set once on `:root`, `50vw` and `50dvh`. Every split and book rule reads them and nothing
  else, so a later `env(viewport-segment-*)` value replaces two lines.
- Height is `100dvh − --fold-y − --safe-b − --psh`: the phone's map box pads by `--safe-b`. The plan strip is above the map
  and plays no part. Chromium reports no inset, so test with a non-zero one as well; ±1px at 669 × 867 in both.
- The full view gets that height as its **minimum**, or "More" would shrink a card with little to say.
- One pure function, `sheetShape(width, height)` → `'split' | 'compact' | 'plain'`, decides in JS and a test checks it against
  the CSS queries. `sheetCover` takes the shape, so the pan and a door's fit are right before the sheet is measured.
- The cap is stated at `index.css:3865` and `3877` and `placeSheet.js:7, 10, 29`, and pinned in `placeSheet.test.js`,
  `mapCalloutClampCascade.test.jsx` and `map-tab.md`: all agree at the end.

Limit: `50dvh` is the middle of the **page**, and Safari's bars mean that is not exactly the crease. Added to the home screen
it is closer. Check on the device.

*Amended 2026-12-28 (browser review of F2).* The first view is **max(the lower half, 300px)**, or **max(the lower half,
340px)** where it holds a weather warning (`:has` on the warning chips), because a shorter split lost the verdict. Without
a warning the half holds at 669x867 even with a 34px bottom inset (the home-screen case). `sheetCover` uses 340 before the
card is drawn, which only pans a little further. Where the first view holds a sub-region button, the sheet grows to its
content: that height at least, max(55%, 340px) at most.

## 4. F2: open sideways, a book

Not phone layout, landscape, 900 to 1100 wide, **500** to 699 tall: the place panel is exactly half the width.

- The lower bound of 500 is ours: a large ordinary phone held sideways is about 956 × 440, and must not change.
- **The seam is the panel's left edge, not its width.** The map box has an 18px margin and a 1px border, so a plain `50vw`
  panel starts 19px left of the fold. Its width is `calc(100vw − --fold-x − the box's right inset)`, the inset as a named
  property; the test measures the edge.
- The same figure in JS: `placePanelWidth()` takes the shape at every caller (`cameraGeometry.js:14`, `usePlacePanelPan.js:29`,
  `mapViewHelpers.js:28`, `placePanelNarrow` from `MapView.jsx:1093`). The shape is subscribed state: the pane's width does not
  change when only the height crosses 500 or 699.
- With Ask docked (1024 and up) the panel always stacks in Ask's column in this range, so the book never shows with it. No work.
- Above 1100, `min(384px, 50%)` stays. The card scrolls and its directions button stays pinned, as now.

## 5. F3: short screens, a compact first view

Phone layout and under 620 tall. This also reaches an iPhone SE and any phone with two apps up.

1. **One-line map header while a place is open:** title and quiet line on one row, the title cut first, with Find, the ⌄
   pull-down (light times, tide, big seas, starting point) and ✕ beside it. The picker row hides. The card's own row steps
   the windows, except high-water rows, unrated nights and older days: those need the card closed, one press away.
   Close `'pulldown'` as the row goes, and give the calls that focus the hidden pill (`useOlderDayLanding.js:84`,
   `useMapDialogs.js:223`) a visible fallback. The map grows by the row's height on selection: test that the pressed place
   ends up clear of the card.
2. **Topics** move to the full view, first in it.
3. **"More about this place"** becomes a 44 × 44 ⌄ beside ×, same accessible name and `aria-expanded`. "Before you set off"
   keeps its own row when it applies.
4. **What the first view holds.** Always: head, any weather warning, the window row, the verdict, the actions, and
   under the verdict the Pro words and a why they make necessary (`verdict-words-plan.md`, 2026-12-28). Kept when they
   apply: the wildlife hide's comfort line, the past window's rating block, the bookmark offer. Full view only: topics, travel,
   high-water and aurora notes, outside picks, the score breakdown.
5. **Height.** The hand-off asks for a floor of 240; #2750 raised it to 340 because a three-line directions button (a walk to say)
   squeezed out the verdict. Both hold if the compact card takes its natural height, between 240 and 340. Above 340, and at
   200% text, the existing squeeze and body scroll take over. `SHEET_FIRST_VIEW_MIN` stays 340 for other shapes, and
   `sheetCover` gets a compact estimate.
6. **One limit, not two.** The rules at `max-height: 600px` (`index.css:9449`, `map.css:4615`) disagree with 620: the plan
   strip hides under the compact query, and the fade shows only when the content is really cut.

**Acceptance.** The header (57), peek bar (74) and 200px of map leave the card 249px at 382 × 580, and the picture this came
from shows neither the ＋ Plan button nor the bookmark. So F3 measures first: at least 200px of map for a card without ＋ Plan
and at least 180px with it. With a walk line and "Before you set off", nothing is clipped. Not applied at 390 × 664 or 390 × 844.

*As built (corrected after the browser review).* 200px of map without + Plan and 180px with it hold for a plain card at
382x580, not for every card: a leave-by leaves 187px, a warning 158px and a past window 109px. A past window's first view
keeps the window row and verdict whole and scrolls the rating block; the 340px cap stands. Where the room between the
map's warning strip and the card is under the two 26px margins, `placeSheetPan` centres the place in it. Tab order in the
one-line header is unchanged (DOM order).

*Amended 2026-12-28 (F3 as built).* The quiet line beside the title is the verdict alone: with the confidence and Best
the title was cut to "Toni…" at 382 wide, and the card states the confidence itself. No separate compact estimate in
`sheetCover`: its existing 340px floor is the compact card's cap. At 382 × 580 a walk line with "Before you set off"
gives a 323px card with nothing cut; adding a weather warning reaches the 340 cap and the middle scrolls (32px).

## 6. F2: unfolding keeps your place

*Built 2026-12-28.* The card memory is a plain object (`utils/cardMemory.js`) rather than React state, and the book panel is
half the map box (`placePanelWidth(w, true)`), which is the same figure as the CSS width.

Closed → open → closed, and rotation, is a resize that may swap `MapCallout` for `MapPlacePanel`.

- **Must survive:** the selected place, the window, the first or full view, the card's scroll where the content allows, an open
  plan page, and focus (on the card's equivalent control, never dropped to the page). Ask's conversation and any unsent words
  are kept; its sheet or dock may close, and reopening it shows them.
- **What resets today**, each to be dealt with:
  - The card remounts (`MapCanvasLayers.jsx:416`), losing its view (`useSheetExpansion.js:15`) and the note, change and admin
    list states (`usePlaceBodyState.js:102-115, 189-190`). The view and scroll move into state `MapView` owns, keyed on the
    place. The scroll resets on mount (`SheetBody.jsx:28-31`, `usePlacePanelHost.js:74-77`) must not wipe what was restored.
  - The map header swaps its children's order (`MapScreen.jsx:200-219`), which remounts the window control: key both.
  - Menus strand: `peek:win`, `peek:tide`, `peek:lay` and `pulldown` going to the panel, `window` coming back. They swallow an
    Escape and reopen on folding. One effect releases them all on a change of layout.
  - Ask's camera re-applies its last move after the resize (`AskCameraController.jsx:267-305`) and can leave the place covered:
    drop that move, or pan again, when the shape changes with a place open.
  - Ask's draft is local to `AskInputRow.jsx:22`: lift it to the Ask context.
- A place opened in the panel folds down to the first view.
- The plan page's Back layer and the map view's `#map/…` url are untouched by a resize: no extra history entry.

**Test:** a full view at 382 × 580 → 951 × 585 → 669 × 867 → 382 × 580: same place, window and view, no reload (a marker on
`window` survives), `history.length` unchanged. The same with the plan page open.

## 7. F4: the rest

1. **Plan page as a book** (§4's shape). Two wrappers that are always there, `display: contents` in every other shape, so a
   resize never remounts: left holds the switch, warnings and answer; right holds the cards, directions and "See on the map".
   That is already the DOM order, so reading and tab order match. Each column scrolls; the left is focusable, since it may hold
   no control. The rule that keeps children rigid (`index.css:9504`) must reach the grandchildren. "How was it?" stays one 560px
   column.
2. **Home screen.** The hand-off says there is no manifest. **There is one**: `vite.config.js`'s `VitePWA` block writes
   `manifest.webmanifest` with `display: standalone`, name, scope, start url and icons, and links it. So: check in
   `scripts/check-entry-closure.mjs`, which already reads `dist`, that it is linked and its icons exist, and change nothing else.
   Sign-in in a home-screen app: tokens live in `localStorage`, which iOS keeps apart from Safari's, so the reader signs in
   once more. Emailed links (reset, verification, invitation) open in Safari, not in the app: they finish there and the
   reader then signs in inside the app. Test each across two separate browser contexts, since Chromium's standalone mode shares
   storage and cannot show the split; only the owner can confirm it on an iPhone.
   If sign-in cannot work there, stop and tell the owner.
3. **Right-edge controls** at 382 wide: nothing cut off or under the safe area.
4. **E2E smoke:** the four viewports in both themes: no sideways overflow, and in the split and book nothing
   but the map and the seam crosses the fold line. The map header spans the book's fold in the design too, so it is exempt. The smoke is a required check: keep it to one spec with shared sign-in.
5. **Guide and landing page:** the hand-off's paragraph, line and screenshots. Read `website-editorial-guide.md` first.
6. **Operations tables in the phone layout from 640px:** the container queries show the table, whose sort headers have a
   15px hit area. Give them the phone's sort select, or a 44px target.

*Built 2026-12-28 (F4).* 1-4 and 6 as planned; the Operations headers take a 44px target (`DataGrid`) rather than the
sort select. The manifest check is `scripts/manifestCheck.mjs`, run by `check:entry`. Only an iPhone can show the
home-screen storage split and where an emailed link opens. The guide and landing pictures are `map-book` and
`map-split` from `scripts/guide-shots`, dark only, like the guide's other shots.

## 8. Order and gates

| PR | Holds |
|---|---|
| F1 | §2: the definition, the variant, the guard, the hook audit |
| F2 | §3, §4, §6 |
| F3 | §5 |
| F4 | §7 |

One PR each, in order, from updated `main`. Each updates `screen-spec.md` (layouts by shape), `map-tab.md` and
`architecture-decisions.md` ("layout by shape, never by device") for what it changes, and `changelog.d`. The first load is
about 3 KB under its script ceiling and under 1 KB under its stylesheet ceiling (46,683 B): never raise either (§2, budget).

## 9. Not in this change

The Viewport Segments and Device Posture APIs, a native app, and any change to what the card says.

## 10. For the owner to check on the device

The crease against the split and the book, with and without Safari's bars; Safari's side column against the right-edge
controls; unfolding with a card open; signing in from the home screen.
