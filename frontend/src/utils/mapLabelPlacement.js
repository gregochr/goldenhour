/**
 * The Map tab's measure-then-place pass, as plain functions (code-quality-plan.md §3 and §4.1): what
 * `components/map/MapLabels.jsx`' layout effect does once a frame has rendered off-screen. A function here
 * reads only its arguments: label nodes (anything carrying `offsetWidth`/`offsetHeight`), the map's
 * container, and the frame the paint built.
 *
 * <p>Order of the passes: measure every candidate; a first pass over the tiers up to the big-seas chips says
 * which of those cannot be placed (their places get their ordinary chip back); the full pass; the Ask picks
 * that did not fit get a bare rank circle; a marked place with no placed label gets its topic badges alone (forced
 * when nothing is clear); the stood-down places go last; a badged chip is drawn back inside
 * its reserved box.
 */

import { seedObstacles } from './labelPlacement.js';
import {
  chipBoxWithinBadgedBox, hasRatedBadge, labelTierOrder, placeLabelPass, withBadgeOverhang, withFallbackChips,
} from './mapLabels.js';
import {
  forcedBox, forcedDot, PICK_DOT_PX, TOPIC_ALONE_NUDGES, topicAloneSize,
} from './mapLabelLayout.js';

/**
 * Live chrome to seed as obstacles (README §6: "the window bar, toolbar (Regions, List, Tide, Filters),
 * legend bar, zoom group, the open callout and any open menu") — every piece of
 * chrome this tab actually ships, live TODAY. Queried each placement pass from
 * `map.getContainer().parentElement` — the wrapper `MapView` renders both the Leaflet container and
 * these React-rendered siblings into.
 *
 * <p>`wf-jump-menu` (P11) is the Regions jump list's own open dropdown, and needs its OWN entry for
 * the same reason `wf-win-menu`/`wf-filters-panel` already do despite nesting inside
 * `wf-map-chrome-tl`: an absolutely-positioned dropdown overflows its trigger
 * chip's own layout box, so the chrome wrapper's `getBoundingClientRect()` does not cover it — only
 * the panel's own rect does. The closed chip needs no entry of its own; the wrapper already covers it.
 *
 * <h2>⚠️ Adding to this list is not free — measure it</h2>
 *
 * <p>The escape ladder is anchor-relative and its reach is small and asymmetric. Measured from the
 * SEEDED (5px-padded) rect's edge: <b>~27.5px vertically</b> for a 17px chip
 * ({@code max(MAP_NUDGES) - h/2 - COLLISION_PAD_Y}, so it depends on the label's height) and
 * <b>6px horizontally</b> ({@code MAP_DX_GAP - COLLISION_PAD_X}) — the horizontal figure being
 * <b>independent of the label's width</b>, because the dx offset scales with {@code w}, so a box's
 * near edge always lands {@code MAP_DX_GAP} past its own anchor rather than clear of the obstacle.
 * <b>Width is the harsher axis.</b> One further asymmetry: an obstacle against the frame's top edge
 * can only be escaped downward, because {@code EDGE_INSET} rejects any box above {@code y = 1}.
 *
 * <p>⚠️ <b>An earlier revision of this note said the opposite</b> — that an obstacle swallowing a
 * label's anchor could never be escaped, and that height rather than width spent the budget. Both
 * are false: about two in five labels whose anchor sits inside the padded control box are placed
 * anyway. (Deliberately not a precise count here — `analyse.mjs` §4 emits one with its own
 * population attached, and a bare figure in a comment is the kind of thing that gets quoted
 * long after the run that produced it.)
 *
 * <p><b>What the panels actually cost</b> (`map-landing-plan.md` §4b.1, residual R7). Seeding a
 * panel does not merely hide the labels beneath it: the greedy pass reshuffles around it and drops
 * labels that had clear air elsewhere on the map, real destinations among them. It gets worse the
 * busier the map is, and worse again with a taller panel — though that is a panel-height effect
 * measured against one roster, NOT a claim that production costs more overall (the dev seed is also
 * denser in chips, which pulls the other way). Still better than not seeding them — that puts
 * labels under an opaque plate — and
 * the obvious cure is a proven no-op: `placeLabelPass` only grows its `boxes` list, so a retry pass
 * after the greedy one recovers nothing by construction.
 *
 * <p>⚠️ <b>A fifth entry deserves a run of the harness rather than an argument</b>
 * (`scripts/measurements/label-obstacle/`) — and read that section's FINDINGS rather than quoting
 * its counts. Those counts moved on all eight of this PR's review rounds, every time because the
 * instrument got more faithful, never because this code changed.
 */
// A function, not a module constant: built per placement pass so no static table sits at module level.
export function obstacleSelector() {
  return [
    // The top-left group's CHILD ROWS, one obstacle each, never the group's own box (Fell F5j T3): the toolbar row now
    // carries the hot-topic chips and can be as wide as the map, so one rectangle around the group would also blank
    // the air beside the narrower warning and Find rows under it. The rows are the toolbar, the whole-sky lines, the
    // window control (when not in the view's header), the Best bet line, the warning rows, the lens strip and the Find rows.
    '[data-testid="wf-map-chrome-tl"] > *',
    '[data-testid="wf-map-chrome-bl"]',
    // The phone's topic column (Fell F5j T3): a frame-level sibling of the chrome groups at the map's right edge,
    // 36px buttons the labels must not run under. It is the container's own box, wide as one button (the container is
    // `pointer-events: none` and shrink-to-fit), so it costs little.
    '[data-testid="wf-topics-column"]',
    // The tide strip (tide-window-plan.md T6/T7): since Fell F5f it opens as a menu under the toolbar, an absolutely
    // positioned child of the toolbar, so the group's rect does not cover it and it needs its own entry. The Lite
    // reader's Pro explainer hangs from the same place for the same reason.
    '[data-testid="wf-tide-strip"]',
    '[data-testid="wf-tide-upsell"]',
    // The empty state's CHIP, centred in the map body — never its `inset: 0` wrapper, which would
    // seed the whole frame and drop every label. Present in the DOM only while the map has no
    // forecast for the window on screen, i.e. only while the rating gate has already removed every
    // rated chip, so on any populated map this entry matches nothing and costs the placer nothing.
    // Measured before seeding: a region name overlapped it by 311px², its bottom edge under the chip.
    '[data-testid="wf-map-no-forecast"]',
    '[data-testid="wf-map-no-places"]',
    '[data-testid="wf-win-menu"]',
    '[data-testid="wf-jump-menu"]',
    '[data-testid="wf-filters-panel"]',
    '[data-testid="wf-legend-panel"]',
    // The drilldown's two levels (map-landing-plan.md §3 L5, L6). ⚠️ **Each needs its OWN entry**,
    // and the first cut of this comment gave the wrong reason for it — it said the panel "nests
    // inside `wf-map-chrome-tl`", which was true for about an hour: L5's review moved it out to
    // frame level at z-index 1150 and the note did not follow. The standing reason is simpler and
    // survives that move — a panel is its own absolutely-positioned element, several hundred pixels
    // tall, and nothing else in this list has a rect that covers it. Without an entry the obstacle
    // stayed the ~504×40px window control while the panel covered chips the placer believed were
    // clear, and perversely SHRANK at the moment the panel replaced the menu. The two levels are
    // mutually exclusive, so at most one of these ever matches.
    '[data-testid="wf-win-panel"]',
    '[data-testid="wf-reg-panel"]',
    '[data-testid="viewline-upsell-chip"]',
    '[data-testid="viewline-upsell-popover"]',
    // Not once it has faded (phones only, `MapScoredToast`): an invisible chip must not hide a label.
    '[data-testid="photocast-scored-legend"]:not(.wf-map-scored-legend-gone)',
    // The docked place panel (map-place-panel-plan.md K1, section 6 #9): full height down the map's right edge, so a label
    // placed under it would be hidden. The phone's floating card is not an obstacle (it follows its point), only the
    // panel, which is why the entry names the variant.
    '[data-testid="map-callout"][data-variant="panel"]',
  ].join(', ');
}

/**
 * Leaflet's OWN bottom-right corner container — the zoom control and the centre-on-home control share it, and
 * it is a child of the map's container rather than a sibling, so the sibling selector cannot reach it.
 */
const LEAFLET_CORNER_SELECTOR = '.leaflet-bottom.leaflet-right';

/**
 * A box standing on the frame's bottom edge for a surface that is not in the DOM list (the phone's peek
 * sheet), in the page's coordinates; null when nothing is covered. Clamped as the sheet's own CSS is, so it
 * never covers the window pill.
 *
 * @param {{left: number, top: number, width: number, height: number}} containerRect the map container's rect
 * @param {number} bottomInset the sheet's target height, px
 * @param {number} pillClearance what the sheet leaves clear at the top of the frame, px
 * @returns {?{left: number, top: number, width: number, height: number}} the rect, or null
 */
export function bottomInsetRect(containerRect, bottomInset, pillClearance) {
  const covered = Math.min(bottomInset, Math.max(containerRect.height - pillClearance, 0));
  if (!(covered > 0)) return null;
  return {
    left: containerRect.left,
    top: containerRect.top + containerRect.height - covered,
    width: containerRect.width,
    height: covered,
  };
}

/**
 * The obstacles the placer works around: the live chrome and the peek sheet's box, each padded 5 px.
 *
 * @param {?object} map the Leaflet map (only `getContainer` is read)
 * @param {number} bottomInset the peek sheet's target height, px
 * @param {number} pillClearance what the sheet leaves clear at the top of the frame, px
 * @returns {Array<object>} the seeded obstacle boxes, empty without a container
 */
export function collectObstacles(map, bottomInset, pillClearance) {
  const containerEl = map?.getContainer?.();
  if (!containerEl) return [];
  const containerRect = containerEl.getBoundingClientRect();
  // Two roots: the React-rendered chrome is the container's SIBLINGS, Leaflet's bottom-right corner a CHILD.
  const siblingChrome = containerEl.parentElement
    ? [...containerEl.parentElement.querySelectorAll(obstacleSelector())]
    : [];
  const leafletChrome = [...containerEl.querySelectorAll(LEAFLET_CORNER_SELECTOR)];
  const rects = [...siblingChrome, ...leafletChrome].map((el) => el.getBoundingClientRect());
  const sheet = bottomInsetRect(containerRect, bottomInset, pillClearance);
  if (sheet) rects.push(sheet);
  return seedObstacles(rects, containerRect, 5);
}

/**
 * A box for a label from its rendered node: the base item with the node's width and height, or null when the
 * node is missing or still zero-sized.
 *
 * @param {object} base the item (key and point)
 * @param {?{offsetWidth: number, offsetHeight: number}} node the label's node
 * @returns {?object} the measured item
 */
export function measureItem(base, node) {
  const w = node?.offsetWidth ?? 0;
  const h = node?.offsetHeight ?? 0;
  return w > 0 && h > 0 ? { ...base, w, h } : null;
}

/**
 * A chip's measured item. The rated badge hangs 9px right and 7px up outside the chip's own box, which
 * `offsetWidth` does not count (outcome-rating-plan.md §1 #4): the overhang is reserved too, and the chip is
 * drawn back at its own place at the end of the pass.
 *
 * @param {{current: Map<string, object>}} chipRefs the chip nodes by name
 * @returns {Function} entry to measured item, or null
 */
export function chipMeasurer(chipRefs) {
  return ({ spot, x, y }) => {
    const item = measureItem({ key: `chip:${spot.name}`, x, y }, chipRefs.current.get(spot.name));
    if (!item) return null;
    return hasRatedBadge(spot) ? withBadgeOverhang(item) : item;
  };
}

/**
 * Measures every candidate of a frame from the nodes it rendered.
 *
 * @param {object} frame the frame the paint built
 * @param {object} refs {@code homeRef}, {@code ringRefs}, {@code regionRefs}, {@code chipRefs} and
 *   {@code seasRefs}: each a {@code {current}} holder (the keyed ones hold a Map of nodes)
 * @returns {object} the measured tiers {@code home}, {@code rings}, {@code picks}, {@code regions},
 *   {@code bigSeas}, {@code chips} and the chip measurer
 */
export function measureFrame(frame, refs) {
  const measuredChip = chipMeasurer(refs.chipRefs);
  const keyed = (list, store) => list
    .map((it) => measureItem(it, store.current.get(it.key))).filter(Boolean);
  return {
    home: frame.homeItems.map((it) => measureItem(it, refs.homeRef.current)).filter(Boolean),
    rings: keyed(frame.ringItems, refs.ringRefs),
    // Ask PhotoCast's picks are placed BEFORE the region names (F3): they are the answer.
    picks: frame.chips.map((chip) => (chip.spot.askPick ? measuredChip(chip) : null)).filter(Boolean),
    regions: keyed(frame.regionItems, refs.regionRefs),
    // The big-seas chips (F2) sit between the regions and the ordinary chips.
    bigSeas: frame.bigSeasItems
      .map((it) => measureItem({ key: it.key, x: it.x, y: it.y }, refs.seasRefs.current.get(it.locationId)))
      .filter(Boolean),
    chips: frame.chips.map((chip) => (chip.spot.askPick ? null : measuredChip(chip))).filter(Boolean),
    measuredChip,
  };
}

/**
 * The ordinary chips of the places whose big-seas chip could not be placed: such a place would otherwise have
 * no label at all, so its ordinary chip comes back as a candidate in the ordinary tier.
 *
 * @param {object} frame the frame
 * @param {Map<string, object>} bigPlaced the first pass's boxes by key
 * @param {Function} measuredChip the chip measurer
 * @returns {Array<object>} the fallback chips, measured
 */
export function fallbackChipsFor(frame, bigPlaced, measuredChip) {
  const failedNames = new Set(frame.bigSeasItems
    .filter((it) => !bigPlaced.has(it.key)).map((it) => it.name));
  return frame.fallbackChips
    .filter(({ spot }) => failedNames.has(spot.name))
    .map(measuredChip).filter(Boolean);
}

/**
 * No pick is ever unmarked: a pick chip the greedy pass could not fit falls back to its BARE RANK CIRCLE,
 * placed against everything already committed, and if even that has no clear air it is put on its own point
 * regardless. Only a pick whose point is outside the frame has nowhere to be drawn. Writes into {@code placed}.
 *
 * @param {object} frame the frame
 * @param {Map<string, object>} placed the committed boxes by key (written to)
 * @param {Array<object>} obstacles the seeded chrome obstacles
 * @returns {Set<string>} the names drawn compact
 */
export function placePickDots(frame, placed, obstacles) {
  const compact = new Set();
  for (const { spot, x, y } of frame.chips) {
    if (!spot.askPick || placed.has(`chip:${spot.name}`)) continue;
    const dot = placeLabelPass(
      [{
        key: 'dot', x, y, w: PICK_DOT_PX, h: PICK_DOT_PX,
      }],
      frame.width,
      frame.height,
      [...obstacles, ...placed.values()],
    ).get('dot') ?? forcedDot(x, y, frame.width, frame.height);
    if (dot) {
      placed.set(`chip:${spot.name}`, dot);
      compact.add(spot.name);
    }
  }
  return compact;
}

/**
 * Whether a marked place has a label of any kind on the map: its ordinary chip (a pick drawn as its bare rank
 * circle does not count: the circle hides the badges), or the big-seas chip that stands for it.
 *
 * @param {object} frame the frame
 * @param {Map<string, object>} placed the committed boxes by key
 * @param {Set<string>} compact the names drawn compact
 * @param {object} spot the marked place
 * @returns {boolean} whether a placed label already carries its badges
 */
function hasPlacedLabel(frame, placed, compact, spot) {
  if (placed.has(`chip:${spot.name}`) && !compact.has(spot.name)) return true;
  return frame.bigSeasItems.some((it) => it.name === spot.name && placed.has(it.key));
}

/**
 * A marked place's badges ALONE, for every marked place in view with no placed label (its chip lost the collision,
 * it is a compact pick, or its big-seas chip is not drawn). Sized by arithmetic, walked down their own ladder (no dx)
 * after the picks' dots and before the stood labels; a group that fits nowhere is still drawn, clamped into the frame,
 * and its box committed, so a symbol is never dropped. Writes {@code topic:<name>} boxes into {@code placed}.
 *
 * @param {object} frame the frame
 * @param {Map<string, object>} placed the committed boxes by key (written to)
 * @param {Array<object>} obstacles the seeded chrome obstacles
 * @param {Set<string>} compact the names drawn compact
 */
export function placeBadgesAlone(frame, placed, obstacles, compact) {
  const items = (frame.marked ?? [])
    .filter(({ spot }) => !hasPlacedLabel(frame, placed, compact, spot))
    .map(({ spot, x, y }) => ({
      key: `topic:${spot.name}`, x, y, ...topicAloneSize(spot.topicMarks.length),
    }));
  if (items.length === 0) return;
  const fitted = placeLabelPass(
    items,
    frame.width,
    frame.height,
    [...obstacles, ...placed.values()],
    { dy: TOPIC_ALONE_NUDGES, dx: () => [0] },
  );
  for (const item of items) {
    const box = fitted.get(item.key) ?? forcedBox(item.x, item.y, item, frame.width, frame.height);
    if (box) placed.set(item.key, box);
  }
}

/**
 * The stood-down place labels: a THIRD pass, after everything else is committed, so a stood label can only
 * ever take air nothing else wanted. Never part of `labelTierOrder`. Writes into {@code placed}.
 *
 * @param {object} frame the frame
 * @param {Map<string, object>} placed the committed boxes by key (written to)
 * @param {Array<object>} obstacles the seeded chrome obstacles
 * @param {{current: Map<string, object>}} stoodRefs the stood label nodes by place key
 */
export function placeStood(frame, placed, obstacles, stoodRefs) {
  const stoodItems = frame.stood
    .map(({ place, x, y }) => measureItem({ key: `stood:${place.key}`, x, y }, stoodRefs.current.get(place.key)))
    .filter(Boolean);
  if (stoodItems.length === 0) return;
  const stoodPlaced = placeLabelPass(stoodItems, frame.width, frame.height, [...obstacles, ...placed.values()]);
  for (const [key, box] of stoodPlaced) placed.set(key, box);
}

/**
 * A badged chip was placed as its badge-inclusive box; the chip is DRAWN inside it. Done last, so every pass
 * saw the whole reserved box and only the style reads this one. Writes into {@code placed}.
 *
 * @param {object} frame the frame
 * @param {Map<string, object>} placed the committed boxes by key (written to)
 */
export function restoreBadgedBoxes(frame, placed) {
  for (const { spot } of [...frame.chips, ...frame.fallbackChips]) {
    const key = `chip:${spot.name}`;
    const box = placed.get(key);
    if (box && hasRatedBadge(spot)) {
      placed.set(key, { ...chipBoxWithinBadgedBox(box) });
    }
  }
}

/**
 * The whole measure-then-place pass for one frame.
 *
 * @param {object} args {@code frame}, {@code refs} (as {@link measureFrame}, plus {@code stoodRefs}),
 *   {@code selectedName}, and {@code seedFor}, a function that reads the live obstacles (called once per
 *   placement pass)
 * @returns {{placed: Map<string, object>, compact: Set<string>}} the boxes by key and the compact picks
 */
export function placeLabelFrame(args) {
  const {
    frame, refs, selectedName, seedFor,
  } = args;
  const measured = measureFrame(frame, refs);
  const {
    home, rings, picks, regions, bigSeas, chips, measuredChip,
  } = measured;
  // A big-seas chip the pass cannot fit leaves its place with no label (its ordinary chip was withheld). The
  // greedy pass is deterministic and the big-seas tier precedes the ordinary one, so a first pass over the
  // tiers up to the big-seas chips says exactly which of them will fail.
  const bigPlaced = placeLabelPass(
    labelTierOrder({
      home, rings, picks, regions, bigSeas,
    }),
    frame.width,
    frame.height,
    seedFor(),
  );
  const fallbacks = fallbackChipsFor(frame, bigPlaced, measuredChip);
  const items = labelTierOrder({
    home,
    rings,
    picks,
    regions,
    bigSeas,
    chips: withFallbackChips(chips, fallbacks, selectedName == null ? null : `chip:${selectedName}`),
  });
  const obstacles = seedFor();
  const placed = placeLabelPass(items, frame.width, frame.height, obstacles);
  const compact = placePickDots(frame, placed, obstacles);
  placeBadgesAlone(frame, placed, obstacles, compact);
  placeStood(frame, placed, obstacles, refs.stoodRefs);
  restoreBadgedBoxes(frame, placed);
  return { placed, compact };
}
