# The map's place card docks on a laptop (K1–K6) — plan

**Status:** plan. Owner request and design handoff, 2026-11-28 ("The pop-up doesn't let me see the location
itself on the map, so could it be draggable? Also the text is truncated."). The handoff's design is
"Docked"; "Beside" and "Draggable" were rejected there (a draggable card makes the reader fix a placement bug by
hand, every tap, and is confused with panning the map).

The handoff asks for one PR. It is split into **three phases, one PR each** (CLAUDE.md step 7), because K5 and
K6 each reach into the Ask dock and the shell, and a single diff over `MapCallout`, `MapView`, `WindowFirstShell`,
`AskDock` and the CSS would be too large to review well. The handoff's real requirement, "be ruthless: the
anchoring maths, the measure pass, the clamp and their tests go in the same PR", is kept: everything the laptop
no longer uses is deleted in P1, not later.

## 0. Where the code differs from the handoff (read before building)

1. **The phone uses `MapCallout` too.** On the phone the floating card sits above the collapsed peek sheet and
   uses `anchorCallout`, the band/measure pass, the max-height ceiling and `panInside`. So those **stay, on the
   phone path only**. The handoff's "Phone: not part of this change" holds: the phone is unchanged.
2. **"Laptop" here means every width that is not the phone** (`useIsMobile()` false, ≥ 640 px): that is every
   width where the map does not mount `MapPeekSheet`. The tablet band (640–1023) has no Ask dock (it uses the Ask
   sheet), so K5 does not apply there, but K1–K4 do. The panel is `width: min(384px, 50%)` of the map pane so a
   640 px tablet still keeps half its map.
3. **The callout is not a Back layer** (`reference/map-tab.md`, "Back and the Map tab"), and the handoff's "still
   one dialog in `dialogHistory`, as the card does today" means *no change*: the panel is not registered either.
   Back still never changes the map selection. The four-day sheet over the map stays the one map layer.
4. **The handoff's "event box"** is the verdict row (`.wf-callout-verdict`: kind word, day · time, score badge).
5. **A selection ring already exists** (`.wf-selmk`, gold 1.5 px, drawn by `MapCallout`). K1 restyles it; it is
   not a new element.
6. **On desktop an Ask pick opens no callout today** (`ask-photocast-plan.md` §2.7; the camera flies to it).
   K5 changes that on purpose: a pick opens the place panel. The phone's pick-opens-callout behaviour
   (`phone-pick-callout-plan.md`) is unchanged.
7. **Escape does not return focus to the marker today** (the callout rung of `MapView.handleMapPaneKeyDown`
   only clears the selection; ✕ goes through `closeCallout`, which does). P1 routes Escape through
   `closeCallout`.

## 1. Phases

| Phase | Scope | PR |
|---|---|---|
| P1 | K1 the docked panel, K2 the whole write-up, K3 the header, K4 the small fixes; delete the laptop anchoring; the side-column type scale (K6's properties) defined and used by the panel | 1 |
| P2 | K5: the panel shares Ask's column (stacked, Back to Ask, Pick n of N, side by side ≥ 900 px map) | 2 |
| P3 | K6 for the Ask dock (rows, input, labels, coarse-pointer scope), the gold .6 border on the masthead field and dock input, screen-spec §3 (guide copy and shots ship with P1 and P2, §6) | 3 |

Between P1 and P2, with Ask docked, the panel docks at the map's own right edge (the map already stops at
Ask's column), so nothing is covered; it is only narrower than the final design.

## 2. P1 — the docked panel

### 2.1 Component split

- Extract the card's **content** (everything inside `.wf-callout-body` and the actions) into
  `components/map/MapPlaceBody.jsx` (props as `MapCallout`'s today, minus positioning). No behaviour change in it
  beyond K2–K4.
- `MapCallout.jsx` keeps the **phone** floating card: the ring, the anchoring, the band/measure pass, the
  max-height ceiling, `panInside`/`PAN_PADDING`, rendering `MapPlaceBody`. It no longer has a desktop branch
  (`CALLOUT_WIDTH` 286 goes; only the phone width remains).
- New `components/map/MapPlacePanel.jsx` (non-phone): renders the ring at the point and the docked panel, with
  `MapPlaceBody` inside. `MapView` mounts `MapPlacePanel` when `!isMobile`, `MapCallout` when `isMobile`, from the
  same props. Keep `data-testid="map-callout"` on the panel's root so the ~40 `MapView*` tests and the E2E specs
  keep their hook; add `data-variant="panel"` / `"card"`.
- `utils/mapCallout.js`: `calloutBand`, `anchorCallout`, `CALLOUT_GAP`/`CALLOUT_MARGIN`/`CALLOUT_MIN_BAND` are now
  phone-only. Move them to `utils/mapCalloutPhone.js` (imported only by `MapCallout.jsx`), with their tests, so
  nothing shared carries code the laptop does not use. The content helpers (`calloutLeaveBy`, `calloutFacts`,
  topics, gloss, `NIGHT_RETRY_LINE`, `isCoastalTidalLocation`) stay in `utils/mapCallout.js`.

### 2.2 Layout (K1)

- The panel portals into the map's chrome root (as the card does today), `position: absolute; top: 0; right: 0;
  bottom: 0; width: min(384px, 50%)`: full height of the map view, which already starts below the app bar. Left
  border (`--line`), soft shadow, no tail, the surface colour of today's card. z-index: the card's 1350.
- Inside: a fixed **head** (name, bookmark icon, ✕), a **scrolling body** (`overflow-y: auto`,
  `overscroll-behavior: contain`), fixed **actions** at the foot. `role="region"` (not `dialog`, not modal),
  `aria-label="<name>"`; the map stays usable.
- **Right-hand controls move left** while it is open: the map pane gets `data-place-panel="open"` and a
  `--wf-place-w` custom property set to the panel's measured width; `.wf-map-chrome-tr`, Leaflet's
  `.leaflet-bottom.leaflet-right` stack and the scored-legend toast (`right-[54px]` in `MapView`) read
  `right: calc(<their offset> + var(--wf-place-w, 0px))`, transition `right 350ms`, `none` under
  `prefers-reduced-motion`. The toast's Tailwind arbitrary class is replaced by a named class so the CSS rule can
  reach it. `.wf-map-chrome-tl`'s `max-width: calc(100% - 308px)` subtracts the panel width too.
- **Selecting another marker swaps the content**; the panel does not close and reopen (no exit/enter
  animation between places; key the body's scroll to the place so it resets to the top).

### 2.3 Keep the view; pan only if needed (K1)

New pure helper in `utils/mapCallout.js`:

```js
/** @returns {[dx, dy] | null} the panBy that brings `point` to the centre of the clear area, or null. */
export function placePanelPan({ point, size, panelWidth, obstacles, edge = 60 })
```

- `size` is the map container size; the **clear area** is `[edge, edge, size.x - panelWidth - edge,
  size.y - edge]`.
- `obstacles` are rects in container pixels (the right-hand controls' `getBoundingClientRect`, made relative to
  the container, read after the shift has been applied, i.e. using their final `right` = offset + panel width,
  computed rather than measured mid-transition).
- If `point` is inside the clear area and not inside any obstacle, return `null` (the map doesn't move).
  Otherwise return the delta to the centre of the clear area.
- `MapPlacePanel` runs it once per **newly selected place** (keyed by location name + event, as `panInside` is
  today) and calls `map.panBy(delta, { animate: !reducedMotion })`. Never on a re-render of the same place, never
  when the panel closes ("the map doesn't jump back").
- Tests: inside → null; under the panel → pan; under the controls → pan; within 60 px of each of the four edges
  → pan; panel narrower at 640 px; the centre maths.

### 2.4 The ring (K1)

`.wf-selmk` becomes a 2 px ring in ink (`--ink`, bone), same diameter, pulsing twice on open (a 2-iteration
`@keyframes` scale/opacity, ~600 ms each; restart per newly selected place by keying the element), static
under `prefers-reduced-motion`. The marker label keeps its `data-selected` outline. Phone ring: unchanged.

### 2.5 Close and focus (K1)

- ✕ and Escape both go through `MapView.closeCallout()` (focus to the visible selected chip/label/pin, else the
  pane). Change the Escape ladder's callout rung to call it. Escape while focus is in the panel closes it (the
  panel is inside the map pane, so the pane's keydown handler sees it; check `foreignModalOver` still bails
  correctly).
- A press inside the panel must not deselect the map: the panel is outside Leaflet's click target as today's card
  is; pin it with a test.
- `useOutsideDismiss` / `mapForeignModal`: the panel is not modal and is not a foreign modal. Opening a
  menu (Regions, Filters) while the panel is open keeps the panel open, as today.

### 2.6 K2 — the whole write-up

- Delete `-webkit-line-clamp`/`display: -webkit-box` on `.wf-callout-reason-text` and its `⋯` comment, and
  delete `test/mapCalloutClampCascade.test.jsx`'s clamp pin (rewrite it to pin *no* clamp, on both variants:
  the phone card's body already scrolls inside its max height).
- The reason prose and the hide/comfort copy: IBM Plex Sans, `var(--side-prose)` (14 px / 1.5), not Newsreader
  italic, on both variants. "Four days here ›" stays the link to the four-day sheet.

### 2.7 K3 — the header

- The bookmark becomes an icon button next to ✕: the D1 bookmark glyph, lilac when set, `aria-pressed`,
  `aria-label` "Bookmark <name>" / "Remove bookmark <name>". Same `FavouriteToggle` logic and testId
  (`map-callout-favourite`); add an `icon` variant to `FavouriteToggle` rather than a second component. The
  Lite upsell (`FavouriteUpsell`) is unchanged.
- Delete the verdict row's event box (kind word and day · time). Keep the rating badge on its own line under the
  region line, followed by a quiet mono `sunrise tomorrow` (`<event kind lower> <day word>`, from the same
  helpers the row uses). Past windows' "How was it?" and every conditional line stay where they are.
- The name is 16 px / 700 and wraps; the controls never wrap (flex: the name `min-width: 0`, the controls
  `flex: none`).

### 2.8 K4 — smaller fixes

- Leave by: `Leave by 06:51 · arrive 07:38`. The `… , 20 min before sunrise` suffix leaves `calloutLeaveBy`'s
  detail string; the full sentence moves to the line's `title`. Check `mapDrilldown.js`'s use of
  `calloutLeaveBy` and keep its output as it is if it reads the suffix.
- **Topics become one line of text**, `Topics here: Fresh snow · Snow on the fells` (they are not pressable
  today; they stay not pressable). Both variants.
- Tide block: unchanged apart from wrapping.

### 2.9 The side-column scale (K6, defined in P1)

In `index.css`, on the place panel (P3 adds the Ask dock), scoped `@media (pointer: fine)`:
`--side-k` (mono 10 px, 600, .1em, uppercase labels), `--side-val` (mono 11 px), `--side-row` (13 px),
`--side-row-h` (36 px), `--side-prose` (14 px), `--side-title` (16 px), `--side-ctl-h` (34 px),
`--side-radius` (9 px). Panel uses them: title, labels (DRIVE, LEAVE BY), values, prose, the action buttons
(34 px, radius 9, not pills). Under `(pointer: coarse)` the panel's actions and ✕ stay 44 px targets. Delete the
per-rule sizes these replace on the panel.

### 2.10 Docs (in the P1 PR)

- `docs/engineering/reference/map-tab.md`: the v2 summary, the callout sections and "Back and the Map tab"
  (name the panel; it is still not a Back layer; Escape now returns focus to the marker).
- E2E `smoke/roles.spec.js`'s 1000 px-tall viewport comment: the floating card no longer covers chips on
  desktop; restore the default viewport if the spec passes without it.

### 2.11 Tests to write or rewrite (P1)

- `MapPlacePanel.test.jsx`: docked root and variant; swaps content on a new place without unmounting; ring
  keyed per place; pan called once per new place with the helper's delta and not when null; no pan on close;
  ✕ calls `onClose`; head/body/actions structure; reduced motion.
- `mapCallout.test.js`: `placePanelPan` cases (§2.3); `calloutLeaveBy` new detail and title.
- Move `calloutBand`/`anchorCallout` tests to `mapCalloutPhone.test.js`; `MapCallout.test.jsx` keeps only the
  phone-path anchoring/pan/maxHeight tests (render with `useIsMobile` true).
- `MapView` Escape test: focus returns to the selected chip.
- CSS cascade tests (the repo's pattern, as `mapCalloutClampCascade`): no clamp; Plex Sans prose; controls'
  `right` reads `--wf-place-w`; reduced-motion removes the transition and the pulse.
- Bookmark icon button: `aria-pressed`, label, lilac class when set.
- No coverage floor lowered.

## 3. P2 — sharing Ask's column (K5)

Applies only where the Ask dock exists (`useAskSurface` band desktop or wide, ≥ 1024 px).

- **Stacked (default).** When Ask is docked and a place is selected, the place panel portals into a slot inside
  `.wf-ask-dock` (a `position: absolute; inset: 0` layer over the dock's inner content; the aside gains
  `position: relative`), not into the map's chrome root. The map keeps its full width; the panel is Ask's width.
  - Ask **stays mounted** underneath (it already is: the dock is open), its inner content `inert` and
    `aria-hidden` while covered, so its conversation, scroll position and typed text are kept by construction.
  - The panel's head shows `‹ Back to Ask` in place of ✕. While the panel is up the map keeps its ring on the
    place. Back to Ask (or Escape) closes the panel the way ✕ does (the selection clears, so the ring goes; the
    map does not move) and Ask shows; focus returns to the element that opened it (the pick card, or the
    marker; fall back to the dock's scroller).
  - The right-hand controls do not shift in stacked mode (the panel is not over the map).
- **Pick n of N ‹ ›.** When the selected place is one of the current Ask answer's picks, the panel's bar shows
  `Pick 1 of 3` with ‹ › that call the same `onSelect(rank)` the pick cards call (`AskContext.selectPick`), so
  `aria-current` moves on the cards. Disabled at the ends (not wrapping).
- **A desktop pick opens the panel.** Selecting a pick (card or numbered marker) on desktop sets the selected
  location (today's `wantsCallout` gate is phone-only; widen it to `!isMobile` when the dock is shown).
  `AskCameraController`'s fly-to on desktop is replaced by `placePanelPan` (pan only if needed); the window
  change a pick carries still happens.
- **Side by side.** When the measured shell width leaves the map at least **900 px** wide with both columns
  (map pane width − 384 ≥ 900, measured with a `ResizeObserver` on the map pane, not a breakpoint), the panel
  docks on the map's right edge as in P1 (Ask stays visible to its right) and has ✕, not Back to Ask.
- **Opening or closing Ask never closes the place panel.** Closing Ask while stacked: the panel re-portals to the
  map's edge (P1 mode). Opening Ask with a panel open: Ask opens and the panel stacks over it with Back to Ask.
  Re-portalling remounts the panel subtree; keep its selected place, and restore focus into the panel if it had it.
- `data-ask-surface` and `mapForeignModal`: a press in either surface dismisses nothing in the other. The slot is
  inside the `data-ask-surface` aside, so outside-dismiss rules already treat it as the dock; pin with a test that
  a press in the stacked panel does not close Ask and does not deselect the map.
- Tests: `AskShellDock`/`MapViewAsk`/`AskCameraController` rewrites for the above; Back to Ask restores the
  dock's typed text and scroll (`inert` not unmount); Pick stepping moves `aria-current`; side-by-side switch at
  the 900 px threshold with a mocked `ResizeObserver`.

## 4. P3 — one type scale, borders, the guide (K6 + guide)

- Apply the `--side-*` properties to the Ask dock under `[data-band="desktop"|"wide"]` and `(pointer: fine)`:
  suggestion rows 13 px at 36 px, the input 34 px / 13 px / radius 9 with the masthead field's look, labels
  (`.wf-ask-k`, `.wf-ask-dock-t`, context chip) mono 10 / 11 px, answer prose 14 / 1.5, pick names 13 px. The
  phone sheet and `(pointer: coarse)` keep 16 px inputs and 44 px targets. Move `askDockCss.test.js` and
  `askCss.test.js`'s 16 px pins under the coarse/phone scope and add fine-pointer pins.
- Gold border `.45 → .6` on `.wf-askf` and the dock input (3.3:1 / 3.5:1 per the handoff).
- `docs/engineering/screen-spec.md` §3: add the side-column scale rows (the handoff's K6 table).
- **Guide:** `landing/guide/map.html#places` rewritten for "the place panel" (laptop) and "the card" (phone):
  opens on the right, the map moves the place into view if needed, the ring marks it, the whole write-up shows,
  "Four days here" opens the four-day sheet. Update laptop "callout"/"map card" wording in `map.html`
  (meta, Find, bookmark, warnings), `weather-warnings.html:65`, `finding-places.html:60`,
  `getting-started.html:63–67`. `guide-search.js` indexes headings at runtime: check, no edit expected.
  Read `docs/engineering/website-editorial-guide.md` first; change only what is now untrue.
- **Shots:** retake `shots/warn-callout.webp`; add `shots/map-place-panel.webp` (the docked panel with Saltburn
  ringed, 1600 px wide); check `map-phone.webp` (phone: unchanged) and `ask-on-map.webp`. Taken from a local
  build with illustrative data, captioned "development build", webp at 2×. Figure ids stay pinned by
  `guideShotPlaceholders.test.js`.

## 5. Acceptance (from the handoff, per phase)

P1, at 1280 × 760 and 1440 × 900 with places mid-map, near each edge, near the top and low left: the selected
point is never under the panel or the right-hand controls; the map pans only when it has to; the write-up is
never clamped; the header is one line for names up to ~28 characters; Escape and ✕ close and return focus to the
marker; selecting another marker swaps without closing; axe passes; no `anchorCallout`, `PAN_PADDING` or
reason `line-clamp` in the laptop path; the phone is unchanged.

P2, at 1280 and 1440 with Ask open: stacked, Back to Ask restores the conversation, scroll and typed text; Pick ‹ ›
steps and moves `aria-current` and keeps the view when both are visible; at 1920 side by side with the map
≥ 900 px; opening or closing Ask never closes a place panel.

P3: the K6 sizes at 1280 with a mouse; 16 px / 44 px under `(pointer: coarse)`; field borders ≥ 3:1; guide
pages and shots updated.

Before/after screenshots at 1280 × 760 and 1440 × 900, including Saltburn mid-map, go on the P1 and P2 PRs.

## 6. Review amendments (binding: where these differ from §2–§4, these win)

Two read-only reviews against the code (P1 layout/pan/phone; P2/P3 Ask, scale, guide), 2026-11-28.

### P1

1. **The phone is unchanged, really.** K2 (no clamp, Plex Sans prose), K3 (header) and K4 (topics line, the leave-by
   wording) apply to the **panel only**. The phone card keeps its clamp, serif reason, verdict row, labelled
   bookmark and pills. `MapPlaceBody` takes a `variant` prop (`'panel' | 'card'`).
2. **State stays in the parent.** `MapCallout`'s `repaintNow` depends on `stripOpen`, `changing`, `adminOpen`,
   `ratingLayout`, `warningLayout`, `adminLayout`, `travelDay` (MapCallout.jsx:642–646, comment :367). Lift that
   state into a hook (`usePlaceBodyState`) called by **both** `MapCallout` and `MapPlacePanel`, passed into
   `MapPlaceBody` as props, so the phone card still re-measures. Test: the phone card re-anchors when the strip
   opens.
3. **Leave by:** the `, 20 min before sunrise` suffix is built in `calloutFacts` (utils/mapCallout.js:234–236), not
   `calloutLeaveBy`. Add an option to `calloutFacts` (e.g. `{ compactArrive: true }`) used by the panel, putting the
   full sentence in a `title` field; the phone keeps today's string. `mapDrilldown.js` is unaffected.
4. **Bookmark icon:** `FavouriteToggle` documents no `aria-pressed` and words carry the state
   (FavouriteToggle.jsx:146–150, pinned by `FavouriteSurfaces.test.jsx:39,45`). Keep that rule: the icon variant
   is mark-only with the words ("Bookmark <name>" / "Remove bookmark <name>") in `sr-only`, **no `aria-pressed`**,
   lilac when set. The Lite `locked` branch gets an icon form too, keeping its "Pro" pill and upsell trigger
   (testId `map-callout-favourite-locked`). Deviation from the handoff, named in the PR.
5. **The verdict row in the panel** becomes: the rating badge (or the state that replaces it today — unscored,
   outside sub-regions, Loading…, retry — and the High-water "Big seas" word beside it), then a quiet mono context
   word: the row's own kind word lower-cased (`sunrise`, `sunset`, the astro/aurora kind word — aurora keeps its
   `data-aurora-level` colour) and the day word (`tomorrow`). The ramp-coloured box and the event **time** go (the
   app bar shows it). Day mode reads as today's row does, without the box. Rewrite `mapCalloutVerdictWrap.test.js`
   / `MapCalloutHighWater.test.jsx` for the panel; keep their phone assertions.
6. **Ring:** panel-only modifier `.wf-selmk--panel` (2 px ink, two pulses, static under reduced motion); the phone
   `.wf-selmk` is unchanged. The panel's ring point is re-projected on map `move`/`zoom`/`resize` through a small
   shared hook (`useMapPoint(latLng)`), as `paint()` does for the card.
7. **Pan:** key on `locKey` only (as `panInside` is), not location+event. `panelWidth = min(384, size.x / 2)`
   computed, never read from the measured property. Skip when `container.offsetWidth === 0` (hidden pane). Stamp
   `ownCameraMoveRef` on every `panBy` (MapView.jsx:1787/4748) so the tide upsell does not close on our own move.
   Keep the pan and the ring in the non-portalled parent (P2 re-portals). Tests: zero-width → no pan; a resize while
   open does not re-pan the same place.
8. **Other camera moves** (`CentreOnHome`, region fits, `homeAndPlacePadding`, MapView.jsx:~918) add the panel width
   to their right padding while the panel is open.
9. **Labels:** add the panel to `MapLabels`' `OBSTACLE_SELECTOR` (MapLabels.jsx:109–141) and fold its open state and
   width into the `chromeKey` nonce so labels re-place when it opens or closes.
10. **Everything else on the right or centred** follows `--wf-place-w` while the panel is open:
    `.wf-map-chrome-tr` (and its `max-width: calc(100% - 68px)`), `.leaflet-bottom.leaflet-right`, the scored-legend
    toast (named class), the counts footer and `.wf-map-empty` (centre on `calc(50% - var(--wf-place-w) / 2)`), the
    tide/topic strips in `.wf-map-chrome-bl` (bound with `max-width: calc(100% - var(--wf-place-w) - 76px)`), the
    Leaflet attribution (capped width). `.wf-map-chrome-tl`'s bound becomes
    `max(calc(100% - 308px - var(--wf-place-w, 0px)), 240px)` (re-run the label-obstacle harness that index.css:3812
    names). The left drilldowns (`.wf-win-panel`, `.wf-reg-panel`, `.wf-bestbet-panel`, index.css:6436/6466/6675)
    get the same `- var(--wf-place-w, 0px)` with a 280 px floor; below that the place panel (z 1350) overlaps them,
    accepted. Tests for each rule. The tooltip (z 1400) may paint over the panel edge: accepted.
11. **Escape:** route the callout rung through `closeCallout`, but refocus the marker only when focus was inside the
    map pane (the header's `publishEscape` path, MapView.jsx:4241, must keep its focus). Test both entry points.
12. **Roles:** keep `role="group"` and the `aria-label "<name>, selected"` on the panel root (e2e and a11y specs
    query it); do not switch to `region`.
13. **Tests also:** the `MapCalloutFacts/-Rating/-Past/-Warnings/-OutsidePicks/-HighWater` files render `MapCallout`
    directly: once it is phone-only, point the laptop cases at `MapPlacePanel` and mock `useIsMobile` true for the
    phone cases. `mapCalloutEdges.test.js` and `driveLockedAbsence.test.js` follow the moved helpers.
    `mapChromeZLadderCascade.test.jsx`'s `CALLOUT_CLASSES` adds the panel class.
14. **The guide copy and shots for P1 ship in the P1 PR** (screen-spec §8: guide updates are part of every PR that
    changes what a reader sees): `map.html` (:37, 46, 72, 74–80, 88, 93, 158, 162 alt), `getting-started.html`
    (:33, 59, 63–67), `finding-places.html:60`, `weather-warnings.html:65`, `this-week.html` (:37, 82),
    `planning.html:43`, `your-places.html:36`. Shots: retake `warn-callout.webp`, add `map-place-panel.webp`.
    **No "development build" caption** (editorial guide rule 3): caption by what the shot shows, add "Example
    forecast." for illustrative ratings, and list interim shots in `landing-screenshots-to-replace.md`.

### P2

15. **Escape in the stacked panel:** AskDock's native Escape listener (AskDock.jsx:111–122) ignores events whose
    target is inside `[data-place-slot]`; the panel handles its own Escape as Back to Ask. Test.
16. **The slot starts below Ask's header** (`top: <head height>`), so Ask's header and ✕ stay live while stacked
    (✕ closes Ask; the panel then moves to the map edge). Before applying `inert` to the dock's body, move focus into
    the panel head in a layout effect. Capture the opener from the pressed element, not `activeElement` (Safari;
    WindowFirstShell.jsx:1681–1684).
17. **`/` and the masthead field while stacked** do Back to Ask, then focus the dock input. When the dock mounts over
    an open panel, it mounts stacked with `focusOnMount={false}`.
18. **Picks open the panel:** the dock's cards and the ‹ › go through `handleSelectAskPick(rank, { callout: true })`
    (which clears a different place first). `wantsCallout`'s `askRowOn` becomes "may open a place"
    (`isMobile || (dockShown && mapOpen)`). Tablet and phone sheet cards keep `callout: false` behaviour as today.
19. **Only on the map:** the stacked portal renders only when `mapOpen && paneVisible`; never over Plan or Coming up.
20. **Slot plumbing:** AskDock publishes its slot node with a callback-ref into a context (as
    `MapScreenContext.windowSlot`, MapScreen.jsx:68/91); MapView reads it. While the dock is still the lazy fallback,
    the panel stays at the map edge.
21. **Mode changes:** stacked → map edge runs the pan once after the dock's resize settles; map edge → stacked does
    not pan. The re-portal remounts only the panel's DOM; pan and ring live in the parent (amendment 7).
22. **Side by side** decides from `documentElement.clientWidth − dock width (360/380) − 384 ≥ 900`, with ~24 px
    hysteresis, not a `ResizeObserver` on the animating pane.
23. **Docked guide:** when the guide docks (AskDock hidden), the panel moves to the map edge; when the guide undocks
    and the dock returns, it stacks again.
24. **Four days here from a stacked panel** passes its opener explicitly (as `askOpenInPlan` does) so focus returns.
25. Do **not** add `position: relative` to the aside: it is already `position: sticky` (a containing block).
26. **Camera:** the answer-level `flyToBounds` (AskCameraController.jsx:155–160) stays; only the selection `flyTo`
    (:176) becomes `placePanelPan`, on the desktop and wide bands. The tablet keeps the fly-to.
27. The P2 PR updates `ask-photocast.html:51` and checks `ask-on-map.webp`.

### P3

28. `askCss.test.js:53–57, 176` forbid `@media` blocks naming `.wf-ask-evc-safety`/`.wf-ask-thread*`: inside the
    media block set only the `--side-*` properties on `.wf-ask-dock[data-band]`; base rules read
    `var(--side-prose, <phone value>)`. The base `.wf-ask-in-field` keeps 16 px (askCss.test.js:136); the dock's
    fine-pointer override is a separate scoped rule; rewrite `askDockCss.test.js:151` to pin both.
29. The dock input's border today is bone .4 and `.wf-ask-in-field` is shared with the phone sheet and the map peek
    field: scope gold .6 to `.wf-ask-dock[data-band] .wf-ask-in-field` and `.wf-askf`. Measured: gold .6 gives
    3.42:1 on the surface (#221A15) and 3.71:1 on the background (#181210); .45 gives 2.49 / 2.70.
30. Targets stay 44 px under `(any-pointer: coarse)` (a touchscreen laptop keeps finger targets); the 34 px scale
    applies under `(pointer: fine) and (not (any-pointer: coarse))`. `data-band` alone suffices (the tablet band never
    mounts the dock).
