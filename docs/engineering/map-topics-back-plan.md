# Map topics back plan (Fell F5j)

**Status:** drafted 2026-12-18 by the planner from the Claude Design handoff `map-topics-back-handoff.zip`
(its `PROMPT.md`, `prototype.html` and five screens; copied to `docs/design/map-topics-back/`). Repo state when
drafted: `main` @ 036f124.

**Naming.** The handoff calls itself "Fell F5h", but F5h is taken (#2278, the Further ahead month bar). This
series is **F5j**. The handoff asks for a line in `docs/design/fell-restyle/DECISIONS.md`; that file is not in
the tree (see `fell-restyle-plan.md`, D3), so the reversal is recorded in `fell-restyle-plan.md`'s owner
decisions instead.

## Owner decisions (2026-12-18, from the handoff)

1. Hot-topic chips come back onto the map. F5e put them in the window menu's pull-down, where the owner could
   not find them, and a topic arriving from This week showed only a faint ring, with no name and no off switch.
2. Topics switch on independently: a **set**, not one-or-none. A second press adds; it never replaces.
3. Each topic marks its places with its own **ink line symbol** in a small round badge. No colour, so warmth
   keeps meaning "worth going". This replaces the shared ring.
4. Compact chips: desktop and tablet on the toolbar row, name only; phone a slim column of 36px icon buttons at
   the map's right edge.

This reverses F5e's move and amends the 4-day-strip cut's first condition (`fell-restyle-plan.md`, "4-day topic
strip ... cut"): the route to every topic is now the chips on the map, which is a stronger route than the
pull-down was. The second condition (the big-seas line's high-water jumps) is untouched: that line stays in
the pull-down.

## Phases

One PR per phase, in order, each through CI and the Codex gate before the next (CLAUDE.md, "How every code
change is made"). Sonnet builds each in its own worktree.

| Phase | Scope | Size |
|---|---|---|
| **T1** | The icon set: `TopicIcon.jsx` and its mirror test. No consumer yet beyond the test. | small |
| **T2** | Symbols replace rings, still single-select: `MapTopicSymbols`, badges inside chips, badges alone, label priority, the callout's topic line, ring code deleted. | large |
| **T3** | The selection becomes a set; chips leave the pull-down for the map (toolbar row / phone column); whole-sky lines; announcements; Escape; the High-water row; the This week door. Reference docs, screen spec, Fell plan note. | large |
| **T4** | The public guide and landing: copy, screenshots, alt text. | small |

Why this split: T2 and T3 are each one coherent change a reviewer can hold. T2 builds its symbol layer to take
**a list of marked topics** from day one (T2 passes a list of zero or one), so T3 only widens the input. Doing
the set first would need a throwaway multi-colour ring; doing symbols first needs nothing thrown away.

Every phase: a `changelog.d/` entry (T3 carries the handoff's user-facing sentence; T1 and T2 get their own
short entries), the frontend's five gates, the changed-lines check, the E2E smoke, and `controlsStandard`
(screen-spec §3 Controls) staying green. Delete, don't hide: what a phase replaces goes in that phase.

---

## T1: the icon set

**New `frontend/src/components/map/TopicIcon.jsx`.** `<TopicIcon type={...} />` returns one inline SVG:
16-unit viewBox, `fill="none"`, `stroke="currentColor"`, `stroke-width` 1.7, round caps and joins,
`aria-hidden="true"`, `focusable="false"`, sized by the caller (CSS, not props: Tailwind or a class). It draws:

| Types | Icon |
|---|---|
| SNOW_FRESH | snowflake: three crossed strokes with chevron tips (as the prototype) |
| SNOW_TOPS | mountain outline with a snow-cap line |
| SNOW_MIST | snowflake over one mist line |
| MIST | three straight fog lines, like a weather map's fog symbol (not ≈, the app's tide sign) |
| SEA_MIST | two fog lines over a small wave |
| FROST_MIST | fog lines with an ice crystal at top-left (away from King tide's top-right moon) |
| INVERSION | a peak rising out of a wavy cloud sea |
| CLEARANCE | the sun breaking from behind a cloud |
| DUST | sun disc over rows of dots (a denser haze) |
| BLUEBELL | bell flower on a stem |
| SPRING_TIDE | a wave under an open (outline) moon |
| KING_TIDE | a wave under a full filled moon (a licensed fill) |
| STORM_SURGE | two waves with an up-arrow beside them: "the water is up" |
| BIG_SEAS | the breaking wave (a stroke; `BoltIcon` is deleted and the bolt never returns) |
| AURORA | curtains rising off a horizon line (not the sparkle, which is the Ask button) |
| NLC | thin wavy noctilucent bands over a horizon line |
| METEOR | short streak with a head |
| SUPERMOON | a big moon disc with three craters |
| EQUINOX | sun on a horizon line |
| ECLIPSE | a dark disc sliding across the sun (a licensed fill) |
| LUNAR_ECLIPSE | crescent |
| anything else | a plain dot (as `topicFallback` today) |

Copy the prototype's SVG paths where it draws one (snowflake, mist, sparkle); draw the rest to the same grid.

**Export** a frozen `TOPIC_ICON_TYPES` list (the types with a drawn icon) and a pure `topicIconKey(type)` (the
icon's identity: the type itself, `'dot'` for unknown) so the test
can check sharing without rendering.

**Test `frontend/src/test/TopicIcon.test.jsx`** in the style of `windowFirstTopics.test.js`: its own literal list
of the backend's 20 topic types plus `BIG_SEAS` (copy the list that test holds; do not import it). It checks:
every type renders an `<svg>` and is not the fallback dot; every type except the two licensed fills (KING_TIDE's
full moon, ECLIPSE's dark disc) carries the stroke attributes above; an unknown type
renders the dot; every type has its own drawing (spring and king differ by their moon). A second test asserts the svg is `aria-hidden`.

This week's chips keep their emoji and swatches. Using these icons there is a separate pass (flag it in the PR).

Changelog: `### Added — line icons for each hot topic` (internal, one sentence).

---

## T2: symbols instead of rings (selection still single)

**STORM_SURGE keeps its rising-water arrow.** The owner's later decision (Claude Design icon review, 2026-12-18, `docs/design/topic-icons-v2/`) gives the breaking wave to BIG_SEAS; STORM_SURGE is drawn as two waves with the arrow beside them. If any T2 work redraws STORM_SURGE as a breaking wave, drop that.

### The model

A new pure helper in `utils/mapViewModel.js` (beside today's `ringedSpotsFor`), **`topicMarksFor(chips,
selectedTypes)`**: from the chips whose type is in `selectedTypes` (in selection order), skipping whole-sky chips
and chips with no `places`, it returns a `Map` from place key to the ordered list of `{type, name, where}` marking
that place. The place key is the identity `ringedSpotsFor` uses (id first, name second; every downstream key is the
name). In T2 `selectedTypes` is `selectedTopic == null ? [] : [selectedTopic]`. BIG_SEAS chips are included (their
places are the day's structures).

`ringedSpotsFor` is renamed `markedSpotsFor`, and the spot flags `topicRing` / `topicRingAdded` become `topicMarks`
(the ordered list) and `topicMarkAdded`. **An unmarked spot carries no `topicMarks` key at all** (an empty array is
truthy and every gate tests truthiness: `visibleSpots`, `chipCandidates`, `stoodList`). When nothing is marked the
helper returns the **same `labelSpots` reference**, as today, so nothing downstream re-runs. Test both.

- Marked places are offered first outside the label budget, exempt from `omitUnrated`, not dimmed (unchanged).
- A marked place the reader's filters dropped is appended with `topicMarkAdded` (unchanged), **except** BIG_SEAS
  structures, which are marked where they already are in the pool but never appended (today's skip, kept).
- `data-topic-ring` becomes `data-topic-mark`; the model field `dataTopicRing` (`mapLabelLayout.js` ~391, ~412)
  becomes `dataTopicMark`.
- Inside `MapView` the "drawn" state (`topicRingPlaces` / `topicRingsDrawn`, feeding `data-topic-selected` and
  `MapCanvasLayers`) is defined from the **union** in `topicMarksFor`, so T3 only widens its input. `hwRingsOn` goes.
- `symbolsAvailable` is a local alias of `heatOffered` (do not rename `heatOffered`; it gates the heat field in many
  files). `LabelsLayer` is already gated on `heatOffered`, so the symbols follow automatically.

### Where a badge is drawn

There are two badge sizes: **in a chip** 18px (12px icon), **alone** 22px (14px icon) as the handoff draws. Both:
`--color-surface` fill, 1.5px `--color-ink` border, 2px `--glass` outer ring (box-shadow), `<TopicIcon>` in
`--color-ink`, `border-radius: 50%`. On a night island (`data-map-surface="night"`) they read the map's surface
tokens as the chips do; no colour helper.

There is no "usual dot" and no "pin label" in today's map: a chip the placer cannot fit is hidden
(`labelBoxStyle`, `display: none`), and the only compact form is the Ask pick's rank circle (`placePickDots`). An
**unmarked** place that loses its chip stays hidden, as now.

1. **Inside a placed label.** A placed location chip, Ask pick chip or big-seas chip for a marked place carries a
   leading `<span class="wf-topic-badges" aria-hidden="true">` with its badges in selection order, inside the
   label's own element, so `offsetWidth` measures them (no overhang arithmetic). Pressing a badge is pressing the
   chip; no nested button.
   - Location chip: its accessible name gains the topic names after the existing clauses and before `warnName`'s
     suffix: "Castlerigg Stone Circle, 3 star, Fresh snow, Mist".
   - Ask pick chip: its name stays the card's own (the pick parity rule, `MapLabelChips.jsx`); the badges are
     decorative there, and the callout's topic line names them.
   - Big-seas chip: its own breaking wave **is** the BIG_SEAS mark (no second wave); other selected topics' badges lead
     inside it.
   - A **compact** pick (rank circle, fixed `PICK_DOT_PX`) hides `.wf-topic-badges` (CSS on `data-compact`), and
     that place gets badges alone (below).
2. **Alone.** Every marked place **in view** that has no placed label of any kind (its chip lost the collision, it
   is a compact pick, or it is a big-seas structure whose chip is not drawn: zoom 13 and above, night or past rows)
   shows its badges alone.
   - Size is computed, not measured (n × 22 + gaps), as `PICK_DOT_PX` is.
   - `placeLabelPass` gains an option for its nudge ladder; badges alone use `dy [0, -14, 14, -24, 24]` (no dx).
     The pass runs after `placePickDots` and before `placeStood`. If it fails, the group is drawn at its anchor
     anyway (clamped to the frame as `forcedDot` is) and its box is committed, so stood labels avoid it: **a
     symbol is never dropped**.
   - It is a `<button type="button">` with `aria-label` and `title` "<place>, <topic names>", class
     `wf-topic-alone` (never `.wf-maplab-chip`, so the dim rule does not touch it), carrying the chips' `data-ask`
     fade, `data-warn` and `data-selected`. Its press does what the place's chip press does (select the place).
   - It is rendered **before** the chips in the DOM, so where a forced group overlaps a chip, the chip wins the
     pointer (the trade-off: a forced badge under a chip is reachable only by keyboard or by zooming).
   - Add its test id to `selectionFocusTarget` (`MapView.jsx` ~5337), so ✕ or Escape on a selected place that
     shows only badges returns focus to them, not to the pane. Remove the stale `map-pin` selector there and the
     "pin labels" comment in `index.css` (~6430) if they match nothing.
3. **No clustering** (CLAUDE.md). Badges nudge; they never merge.

The ring layer is deleted: `MapTopicRings.jsx`, its pane, `TOPIC_RINGS_PANE`, `HEAT_RING_RADIUS`, the halo and
glow constants, `topicRingColourFor` (and its tests in `mapTopics.test.js`), `topicRingColour` in `MapView`, the
`topicRings` prop of `MapCanvasLayers`, and `wf-topic-rings-pane` CSS. Its per-pane renderer lesson goes with the
file (the label layer is not a Leaflet pane). `MapTopicSymbols.jsx` renders one badge group (both sizes); its test
`MapTopicSymbols.test.jsx` replaces `MapTopicRings.test.jsx`.

The big-seas chip's own "ringed when high water falls at the light" ring (`bigSeasChips.js` `ringed`) is a
different thing and stays.

### Words that said "ring"

T2 rewrites them, not T3: `topicAnnouncement` in `utils/mapTopics.js` (~338, "… ringed on the map") and the
High-water sentence in `MapView` (~3962, "N structures ringed") say "marked" instead. Update
`MapViewTopics.test.jsx` (~343, ~367).

### The callout's topic line

A new small component `MapPlaceTopics.jsx` (not inside `MapPlaceBody.jsx`, which is near its `max-lines`), used by
`MapPlaceBody` for both the phone `MapCallout` and the docked `MapPlacePanel`. It takes the place's entry from
`topicMarksFor` (`[]` when none) and renders one line per topic under the title block: `<TopicIcon> Fresh snow ·
~13 cm on the tops` (the name, then the chip's `where` when it has one). Nothing when empty.

### T2 tests

- `MapTopicSymbols.test.jsx`: badges in order; both sizes; `aria-hidden` in a chip; the alone button's name,
  title, press and data attributes.
- `topicMarksFor` / `markedSpotsFor`: order; identity by id then name; whole-sky and place-less chips skipped;
  BIG_SEAS marked but not appended; no `topicMarks` key on unmarked spots; same reference when nothing is marked.
- Label layout: a marked chip carries its badges and its longer name; a pick keeps its name; a big-seas chip shows
  no second wave; a compact pick hides its badges and gets badges alone; under crowding a marked place whose chip is
  dropped keeps its badges (handoff §4 #9, without the dot clause); forced badges are drawn and committed.
- The callout line: present with a topic, absent without.
- Every test that reads the old names: `MapCanvasLayers`, `mapTopicDimCascade`, `test/topicHost.js`,
  `AskPeekStateTable`, `mapLabels`, `mapLabelsEdges`, `mapLabelLayout`, `MapLabels`, `MapLabelsStood`,
  `MapViewTopics`, `mapViewModel`, `mapTopics`. Also `scripts/measurements/label-obstacle/harness/main.jsx`
  (~292). Grep `topicRing`, `data-topic-ring`, `dataTopicRing`, `ringedSpotsFor`, `HEAT_RING_RADIUS`,
  `TOPIC_RINGS_PANE`, `topicRingColour`, `MapTopicRings` and leave none.

Docs in the same PR: `reference/map-tab.md` (rings → symbols, ~24–30), `screen-spec.md` wherever rings are
described, a one-line "superseded by map-topics-back-plan.md T2" at the head of `topic-ring-names-plan.md`.

Changelog: `### Changed — hot topics mark their places with a symbol`.

---

## T3: a set of topics, and the chips back on the map

### Selection model: one reducer

`selectedTopic` becomes a **reducer** (a `useTopicSelection` hook in `hooks/`, pure reducer exported for tests).
Three effects in one commit (reconciliation, the door, the High-water arrival) each read the same render's value;
with arrays, last-writer-wins brings dropped types back. Every write is a dispatched action; no effect writes the
selection from a render-time read. No "primary", no shim. State:

`{ types: string[] /* selection order, no duplicates */, bigSeasAuto: boolean, heldByHw: string[] }`

Actions and their rules:

- **`toggle(type)`**: flips one type's membership. A toggle of BIG_SEAS clears `bigSeasAuto` (it is now the
  reader's). LITE locked types never get here (the upsell opens instead, unchanged).
- **`door(type)`** (the This week door, through `topicDoorStep` / `pickTopicFromStrip` / `pickTopic`): types
  become exactly `[type]`; `bigSeasAuto` false; `heldByHw` cleared. Nonce rules (a)–(e) unchanged; LITE's locked
  tide door unchanged.
- **`hwArrive(onWindowTypes)`** (the daylight High-water row, whose only chip is Big seas: `rowTopics` returns
  `[]` for `kind === 'hw'`): the selected types not on the row move to `heldByHw`; BIG_SEAS is added if absent,
  with `bigSeasAuto` true. If the door already selected BIG_SEAS in the same commit, it is not auto.
- **`hwLeave(onWindowTypes)`**: BIG_SEAS is removed if `bigSeasAuto`; each held type that is on the new window
  comes back (in its old order); `heldByHw` empties. This honours the owner's "other topics the reader switched on
  are untouched": the High-water row cannot show them, so it holds them.
- **`reconcile(onWindowTypes, lockedTypes)`**: drops the types not on the window and any locked type (a `tideLocked`
  change). Returns the **same state object** when nothing drops (no render loop). It **waits** until rows exist and
  `hotTopics` is served (the wait `topicDoorStep` uses, `mapDoorPlans.js` ~271–286): a momentary empty chip list
  (rows loading, a poll serving null, a scope change) never wipes the set. Not dispatched on the High-water row
  (`hwArrive` owns that).
- **`clear()`** (the Escape ladder, ~5825): empties types, `bigSeasAuto` false, `heldByHw` cleared; one level, as now.

Effects dispatch with deps keyed on primitives (a joined string of the on-window types), not on freshly filtered
arrays. A test dispatches door + High-water arrival + reconciliation in one commit and checks the result.

The selection is not stored or put in the URL (confirmed: `mapFilterStorage.js`, `mapRoute.js`,
`dialogHistory.js`, `useBackLayer.js` hold none; `mapHandoff.js` and `mapDoor.js` carry one door type). The builder
checks whether `MapView` stays mounted when the map view closes and states it in the PR (it decides whether a
selection can outlive a visit).

**Dimming**: ordinary markers dim outside the union (T2 already computes it). No topics, no dimming.

### Announcements (one-shot live region)

Every topic writer **appends** to the region with a functional update (never replaces a parked "Window moved to
…" or "High water has passed …" sentence). The exact strings, names joined "A", "A and B", "A, B and C":

| Event | Sentence |
|---|---|
| toggle on | "Mist on. Showing Fresh snow and Mist." |
| toggle off, some left | "Fresh snow off. Showing Mist." |
| toggle off, none left | "Mist off. No topics showing." |
| door | "Mist on." |
| reconcile drops | "Mist is not on this window." / "Fresh snow and Mist are not on this window." |
| High-water arrival | "Big seas on." prefixed by the drop sentence when types were held: "Fresh snow and Mist are not on this window. Big seas on." (now also spoken when nothing was selected) |
| High-water leave, types restored | "Fresh snow and Mist back on." (nothing when none restored) |
| Escape | "Topics cleared." |

`topicAnnouncement` is replaced by a function of (event, chips) returning these; unit-test every row.

### Where the chips live

**`MapTopicChips.jsx`** takes `layout: 'row' | 'column'` (chosen from `isMobile` in JS, never a media query, so a
640px tablet never gets the column) and `selectedTypes`. It keeps its focus parking and the locked-door behaviour.
The F5e comment goes; the whole-sky notice moves out (below). Prune its ESLint suppressions if the rewrite clears
them (`npx eslint src --prune-suppressions`; never re-suppress).

- **Content**: row: `<TopicIcon>` + the name. Column: the icon only. No count or detail. A tide chip whose
  `light.align` is high water on the light keeps its short `HW on the light` mark (row only). Accessible name: the
  state-independent `chip.label` ("Mist, 16 places"; it contains any visible tide clause); `title` the same.
  `aria-pressed` carries the state. `chip.glyph` and `--wf-tc` are no longer read by the map chips (This week still
  uses them). On a touch tablet the count is visible nowhere: accepted.
- **Off**: `--color-surface` glass, `--color-edge` border. **On**: `--color-on` fill, `--color-on-ink` text (the
  Tide button's pressed pair). The `@media (forced-colors)` pressed outline is **rewritten** for the new chips, not
  deleted.
- **LITE locked tide chips** keep `aria-haspopup`, `aria-expanded`, `aria-controls` and, on the phone,
  `aria-disabled` with ", no coastal spot in view". Row: a `.wf-lens-pro` pill and ", Pro" in the name. Column
  (too small for a pill): the greyed treatment and ", Pro" in the `aria-label`.
- **Desktop and tablet (row)**: in the toolbar row after Regions / List / Tide / Filters. The chips are one flex
  item (`display: flex; flex-wrap: wrap; min-width: 0`) whose `border-left` (1px `--color-edge`) plus padding is
  the divider, so the divider never ends a line alone. The toolbar becomes `pointer-events: none` with its
  children `auto` (the `.wf-map-toolbar-row` precedent), so a wrapped row's blank area passes drags. No topics on
  the window: no chips element at all. Keep `useOutsideDismiss` behaviour (a chip press inside the toolbar root
  does not close an open Tide strip).
- **The label obstacle** (`mapLabelPlacement.js` `obstacleSelector`): today the whole `wf-map-chrome-tl` group is
  one rectangle, so a wide toolbar row would also blank the area beside the warning rows. Seed the group's **child
  rows** as separate obstacles instead of the group's box. Re-run `scripts/measurements/label-obstacle/` and put
  its numbers in the PR (the `index.css` ~3556 comment asks for this before the group widens).
- **Phone (column)**: a **frame-level sibling** of the chrome groups, never inside `wf-map-chrome-tl` (on the
  phone that group is full width, `left: 8px; right: 8px`, and its warning rows reach the right edge). Top-right,
  8px in, 36px round buttons (`border-radius: 50%`, C7), 8px apart, `::after { inset: -4px }` (44px target).
  `max-height: calc(100% - var(--psh) - 30px)`, scrolling if it ever overflows. Container `pointer-events: none`,
  buttons `auto`. While it shows, the pane carries `data-topic-column`, which gives the phone chrome-tl
  `right: 52px`. Nothing else lives at the phone map's top-right today (the ✕ is in `MapScreen`'s header; Leaflet's
  corners are bottom-right and hidden on the phone); the builder confirms the scored toast clears it at 390px in the
  browser. Add the column to `obstacleSelector()` and its chip count to the label repaint key (it is outside both
  observed groups).
- **Controls standard**: `controlsStandard.test.js` passes with no allowlist change.

### Whole-sky topics

Each whole-sky topic that is on shows one single-line pill, built from `skyWideNotice` (served fields only):

- Desktop and tablet: under the toolbar row, in `MapTopLeftChrome`, the full text
  (`✦ Aurora tonight · Kp 5 · glow across the UK, any dark north view`, icon via `TopicIcon`).
- Phone: there is no phone legend at the bottom-left (`MapBottomLeftChrome` draws it only off the phone). The
  lines join the phone's bottom-left stack (`bottom: calc(var(--psh) + 22px)`), short form (`skyWideNotice`
  gains a `short` option), and `cornerOccupied` is true while any is on. They stack upward from the peek sheet's
  resting top; an open sheet covers them, which is fine.
- Several on: one line each, in selection order, newest at the bottom.

### The pull-down (`MapPulldownBlock.jsx`)

- The chips leave it. It keeps the light, the Big seas line with its high-water jumps, `MapTideDetail` (Pro) and,
  on the phone, the origin.
- Heading "Tide this window" when the tide detail or the Big seas line shows; no heading otherwise.
- `pulldownHasContent` and `MapTopLeftChrome`'s `pulldown.topics` propType lose `topics`.
- Delete the pull-down's chip CSS (`wf-topics`, `wf-tch`, `wf-pd-also` rules that only served the chips).
- Every comment that still says the chips are in "Also this window": `WindowControl.jsx` ~288,
  `WindowControlMenu.jsx` ~206/228, `useWindowControl.js` ~82, `windowControlPropTypes.js` ~201,
  `MapTopLeftChrome.jsx` ~108/118, `index.css` ~5992/6347/6439, `src/test/e2e/smoke/map-window-menu.spec.js` ~6.

### T3 tests

Update: `MapTopicChips`, `MapViewTopics`, `mapTopicDimCascade`, `MapTideLocked`, `AskPeekStateTable`,
`MapCanvasLayers`, `highWaterUtils`, `test/topicHost.js`, `MapTopLeftChrome`, `WindowControlPulldown`,
`MapViewBigSeas` (~112), `mapPulldownHelpers.js`, the `MapPulldownBlock` tests, and any test that opens the
pull-down to reach a chip.

Add:
1. Two topics on; both chips `aria-pressed="true"`; both badge sets; a shared place shows both in order.
2. From This week with Mist while Fresh snow was on: only Mist.
3. High-water round trip: Fresh snow chosen on sunrise → High-water row (Fresh snow held, Big seas auto) → next
   window: Big seas gone, Fresh snow back if on that window. A reader who toggles Big seas off and on keeps it.
4. Escape clears all, one announcement.
5. A type dropping off the window removes only that type, with its sentence; an empty chip list while rows load
   drops nothing.
6. Desktop chips inside the toolbar row; phone `layout="column"` from `useIsMobile` (class and test id). The
   computed `flex-direction: column` and right-edge position are checked in the Playwright smoke at 390 (jsdom
   cannot evaluate the media query).
7. No topics: no divider, no chips, no column, no `data-topic-column`.
8. The pull-down holds no chip.
9. Every announcement row in the table.
10. Whole-sky: one line per topic; desktop under the toolbar, phone in the bottom-left stack.
11. The reducer: each action, same-reference reconcile, locked-type drop, the one-commit door + arrival + reconcile.
12. LITE: locked chip in the row (Pro pill, name) and the column (greyed, name).

**E2E smoke** (`frontend/src/test/e2e/smoke/`): the seeded fixture has no hot topics, so the spec intercepts
`/api/briefing` with `page.route` and injects two place-marking topics on one window (MIST and SNOW_FRESH), as the
guide-shots script does (`topicBriefing()`). At 390 and 1280: switch on both, both stay pressed,
`document.documentElement.scrollWidth <= innerWidth`; at 390 the column's computed `flex-direction` is `column`
and it sits at the right edge.

### T3 docs

- `reference/map-tab.md`: the chips, the set, the pull-down (~24–30, ~57 for the door), and ~292's "under
  `MapTopicChips`" order; `reference/weather-warnings.md` ~381 likewise.
- `screen-spec.md`: §6.4 the pull-down, the toolbar line (~102) gains the chips, the topic sections.
- `fell-restyle-plan.md` owner decisions: "F5j reverses F5e's move of the topic chips into the pull-down (owner,
  2026-12-18): discoverability, and a selected topic must always be visible and switchable on the map. The
  4-day-strip cut's first condition is now met by the chips on the map."
- Changelog `changelog.d/20261218-fell-f5j-map-topics.md`, `### Changed — hot topics are back on the map`: "Hot
  topics are back on the map: after the toolbar on a computer, down the right edge on a phone. Switch on several at
  once, and each marks its places with its own symbol, so fresh snow on the fells and mist in the dales show
  together. The faint topic rings are gone."

---

## T4: the guide and the landing page

Read `docs/engineering/website-editorial-guide.md` first.

- `landing/guide/map.html` `#hot-topics` (lines ~109–112): retitle "Hot topics on the map", the handoff's
  paragraph verbatim (PROMPT.md §5). Keep the Pro tide line sentence, moved to describe the pull-down (the light,
  Big seas and the tide at the light). Keep the `id="hot-topics"` anchor (other pages link to it; grep).
- Line ~52 (the window control): remove the "then Also this window: a chip for each hot topic…" clause. Leave
  numbered item 7.
- `further-ahead.html` and `landing/*.html`: grep for "window menu", "Also this window", "pull-down", "topic
  chip", "ring"; fix only sentences that describe topics in the window menu or rings.
- `map.html` ~145 ("ringed when high water falls at sunrise or sunset") is the big-seas chip's own ring, which
  stays: leave it.
- Screenshots: the bolt is gone from the app (Fell F5j T1b), so retake **every** guide or landing image that shows a Big seas bolt (the big-seas chip, line, week-menu marker or legend key) or a topic badge or chip (grep the capture script for Big seas states), and any landing image that shows one. T1b changed only the sentence at `landing/guide/map.html` ~145.
- Screenshots: retake `shots/map-hot-topics.webp` as the map's top-left with two topics on (alt text and caption
  updated); retake `map-sunset.webp`, `map-phone.webp` only if their windows show topics. Use
  `frontend/scripts/guide-shots/shots.mjs` and change its hot-topics shot back to the map (F5e pointed it at the
  pull-down; its mock `mock-topics.mjs` has KING_TIDE and SUPERMOON only, so add a second place-marking topic such
  as MIST). Retake `open-map` too (`shots.mjs` ~155 crops the top of the map, which now carries the chips). The home page's `map-phone.webp`, `field-map.webp`, `field-decide.webp` only if they show a window
  with topics (they are production captures; if one needs retaking, list it in
  `landing-screenshots-to-replace.md` for the owner rather than faking it).

- **FAQ and home page** (owner asked, 2026-12-18): checked `landing/faq.html` and `landing/index.html`. Neither
  mentions the window menu, the topic chips or rings, so no sentence is wrong; the editorial guide forbids rewriting
  established copy for a product change. T4 re-greps both after T3 lands. Adding a new FAQ question on hot topics is
  the owner's call; T4 drafts one only if asked.
- **The icons have not had a Claude Design pass.** The prototype drew three (snowflake, mist, sparkle); the other 18
  were drawn by the builder from the handoff's one-line descriptions and checked only by render. The owner may send
  the icon sheet to Claude Design before T3; a redraw lands as its own small PR against `TopicIcon.jsx`.

Changelog: `### Changed — the guide describes hot topics on the map`.

---

## Review log (2026-12-18, four lenses, read-only)

Lenses: selection state; the label layer and symbols; chrome, phone and accessibility; phasing, gates, tests and
docs. Every finding below was checked against the code by the planner and folded into the sections above.

- **Labels (HIGH):** there is no ordinary "dot" and no "pin label" (an unfit chip is hidden); the dot clauses and
  that test are gone. Big seas structures would have lost their marks at zoom 13+, night and past rows: they are
  now marked and get badges alone. A compact Ask pick hides inner badges and gets badges alone. Badges alone are
  sized by arithmetic, use their own nudge ladder, run between `placePickDots` and `placeStood`, are drawn and
  committed when forced, sit before chips in the DOM, and join `selectionFocusTarget`. An empty `topicMarks` is
  truthy, so unmarked spots carry no key. Badges in a chip are 18px so chips do not grow much.
- **Selection (HIGH):** the High-water row only ever has the Big seas chip, so "a reader's Mist survives" needs
  `heldByHw` (planner's call, to honour the owner's "other topics are untouched"). Three effects in one commit
  would overwrite each other's arrays: the selection is a reducer with named actions. Reconcile returns the same
  object when nothing drops, waits for data, and drops locked types. Announcements append and are fixed in a table.
- **Chrome (HIGH):** the phone's top-left group is full width, so the column is a frame-level sibling and the
  group yields 52px while it shows. The phone has no bottom-left legend: whole-sky lines join the phone's
  bottom-left stack. The obstacle becomes per row; the toolbar passes drags; LITE's locked chips get a Pro cue;
  the forced-colours pressed outline is rewritten, not deleted.
- **Gates (HIGH):** the E2E path is `src/test/e2e/smoke/` and the fixture has no topics: the spec intercepts
  `/api/briefing`. T2 rewords the "ringed" announcements. The licensed fills are KING_TIDE's moon and ECLIPSE's disc (T1's test); `BoltIcon` is gone.
  `heatOffered` is aliased, not renamed. The missed rename sites and comments are listed per phase.

Not taken: capping the toolbar row at 504px (it would push the chips onto a second line the design does not
show); the per-row obstacle answers the same concern.
