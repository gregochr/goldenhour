import { useEffect, useRef } from 'react';
import { foreignModalOverPaneOf } from '../utils/mapForeignModal.js';

/**
 * The map chrome's shared outside-click dismissal — one rule, SIX panels
 * (`docs/engineering/map-landing-plan.md` §3 L3/L5/L6, `docs/design/map-landing/README.md` §5).
 *
 * <p>⚠️ <b>It said "four" until L7's completeness sweep, in nine places in this file alone.</b>
 * L3 wrote the rule for the week menu, the Regions list, Filters and the Legend; L5 and L6 then
 * added the drilldown's two levels ({@code MapWindowPanel}, {@code MapRegionPanel}) as consumers
 * and left every count behind. The number is load-bearing in the argument below — "editing three
 * of the four" is the whole case for a shared hook — so a stale one weakens exactly the reasoning
 * a future caller is meant to read.
 *
 * <h2>Nothing closes because you looked at the map</h2>
 *
 * <p>The week menu, the Regions list, Filters and the Legend are all <em>about</em> the map, so
 * reading "Thursday is Poor" and then panning to see where is one action, not two — and losing the
 * list halfway through it made the panel feel like something to be got rid of. A press that lands
 * anywhere inside the map frame therefore dismisses nothing. They close on their own chip, on their
 * close control, or on `Escape`.
 *
 * <p>A press <b>outside</b> the frame still dismisses: the masthead, the tab bar, the page around
 * it. Nothing in the design asks otherwise, and a panel that survives navigating away from the map
 * entirely would be a different (worse) surprise.
 *
 * <p>⚠️ <b>Desktop and tablet only, and the phone genuinely behaves differently.</b> Filters and
 * the Regions list render as a {@code BottomSheet} at ≤639px and pass {@code enabled: false} here,
 * because that sheet is portalled outside {@code rootRef} and this listener would close it on the
 * first tap inside it. But its backdrop is {@code fixed inset-0} with {@code onClick={onClose}} and
 * it locks body scroll — so on a phone a tap on the map DOES dismiss those two, and the map cannot
 * be panned at all while one is open. That is the opposite of the rule above. It is pre-existing
 * (the sheet's own behaviour, unchanged by L3) and is recorded rather than fixed here, because
 * changing it means changing {@code BottomSheet}'s dismiss surface — see map-landing-plan.md §6 Q9.
 *
 * <h2>⚠️ Why this is a shared hook rather than six edits</h2>
 *
 * <p>The rule reads like one change to one handler and is in fact seven call sites: these six
 * `document`-level listeners plus `MapView`'s own Leaflet ground-click controller. The six
 * listeners fire — and commit — <em>before</em> the `click` that controller answers, which is a
 * timeline `MapBackgroundClickController`'s class doc already records having been caught by, in the
 * browser rather than by any test. Editing the controller alone changes nothing observable, and
 * editing five of the six leaves a panel that behaves differently from its neighbours for no
 * reason a reader could infer. One hook makes the six incapable of drifting — which is what let
 * L5 and L6 adopt it in one line each and inherit the whole rule.
 *
 * <h2>The selector, not a ref</h2>
 *
 * <p>The frame is found by climbing from the event target rather than by threading a ref down from
 * `MapView` through six unrelated components, every one of which is rendered inside it.
 *
 * <p>⚠️ <b>This selector is NOT how the rest of the map finds its own frame</b>, and an earlier
 * draft of this comment claimed it was. `MapLabels.jsx` reaches the frame through
 * Leaflet — `map.getContainer().parentElement` — and their `obstacleSelector()` (`utils/mapLabelPlacement.js`)
 * matches *chrome* `data-map-obstacle` attributes, never `map-container`. That route is unavailable here: these panels hold no map
 * instance, and threading one through six components to answer "was this press on the map" would
 * be worse. So the test-id is a deliberate second handle on the same node, not an existing idiom.
 *
 * <p>The trade is that renaming or dropping that attribute silently restores the old behaviour.
 * `MapViewBackgroundClick.test.jsx` guards it by asserting the node COUNT and the nesting rather
 * than taking `[0]` on trust — without that, its own `react-leaflet` mock supplies a second node
 * with the same id and a full revert reads as green. ⚠️ And "exactly one node in the app" is false:
 * `MapView` renders this frame on the Plan-tab overlay too, so two can coexist in the document. It
 * is harmless (the panels are tab-only), but do not write a selector that assumes uniqueness.
 */

/** The map frame. A press inside it dismisses nothing. */
export const MAP_FRAME_SELECTOR = '[data-testid="map-container"]';

/**
 * Ask PhotoCast's docked column (`docs/engineering/ask-photocast-plan.md` §2.6). A press inside it is
 * treated exactly like a press inside the map frame: it dismisses nothing, so choosing a pick card
 * does not close an open drilldown the reader is comparing it with. The dock is a sibling of the
 * whole shell column, outside the map frame and outside every panel's own root, so without this a
 * press in it would satisfy both of the tests below and dismiss the panel.
 */
export const ASK_SURFACE_SELECTOR = '[data-ask-surface]';

/**
 * The guide's docked column and stacked dialog (G2, `docs/engineering/user-guide-plan.md`). Treated like the
 * Ask surface: a press in the panel's own chrome dismisses no Map panel. ⚠️ A press INSIDE the guide's
 * iframe never reaches this document's `mousedown` at all (it is a separate document), so that case
 * needs no rule and none could be written.
 */
export const GUIDE_SURFACE_SELECTOR = '[data-guide-surface]';

/**
 * Whether {@code target} is inside the guide panel's own chrome.
 *
 * @param {EventTarget|null} target
 * @returns {boolean}
 */
export function isInsideGuideSurface(target) {
  return target instanceof Element && Boolean(target.closest(GUIDE_SURFACE_SELECTOR));
}

/**
 * Whether {@code target} is inside Ask PhotoCast's docked column.
 *
 * <p>Same shape, and the same non-{@link Element} rule, as {@link isInsideMapFrame}.
 *
 * @param {EventTarget|null} target
 * @returns {boolean}
 */
export function isInsideAskSurface(target) {
  return target instanceof Element && Boolean(target.closest(ASK_SURFACE_SELECTOR));
}

/**
 * Whether a press on {@code target} should leave the map's panels open.
 *
 * <p>Exported so a caller (and a test) can ask the question without mounting a listener. Anything
 * that is not an {@link Element} — a press that reached `document` itself, which jsdom can produce —
 * is treated as outside the frame, because it certainly is not inside one.
 *
 * @param {EventTarget|null} target
 * @returns {boolean}
 */
export function isInsideMapFrame(target) {
  return target instanceof Element && Boolean(target.closest(MAP_FRAME_SELECTOR));
}

/**
 * Dismisses a map-chrome panel on a press outside it, unless that press was on the map.
 *
 * @param {object} args
 * @param {boolean} args.open whether the panel is open; no listener is mounted while it is not
 * @param {{current: ?Element}} args.rootRef the panel's own root — a press inside it never dismisses
 * @param {() => void} args.onDismiss called for a qualifying press
 * @param {boolean} [args.enabled] false to withhold the listener entirely. The phone surfaces pass
 *        `!isMobile`: there the panel is a `BottomSheet` portalled OUTSIDE `rootRef`, whose own
 *        backdrop is the dismiss surface, so this listener would close it on the first tap inside it
 */
export function useOutsideDismiss({ open, rootRef, onDismiss, enabled = true }) {
  // Held in a ref so a caller may pass a fresh arrow every render without re-subscribing, and
  // without the `exhaustive-deps` disable the call sites each carried separately.
  const onDismissRef = useRef(onDismiss);
  useEffect(() => { onDismissRef.current = onDismiss; }, [onDismiss]);

  useEffect(() => {
    if (!open || !enabled) return undefined;
    function onDocMouseDown(e) {
      if (!rootRef.current || rootRef.current.contains(e.target)) return;
      if (isInsideMapFrame(e.target)) return;
      // Ask's dock is the same kind of neighbour the map is: a press in it is part of the reader's
      // comparison, not a decision to put the panel away (plan §2.6, "Outside press").
      if (isInsideAskSurface(e.target)) return;
      // ...and so is the guide's panel (G2), in whichever of its two non-sheet presentations.
      if (isInsideGuideSurface(e.target)) return;
      // ⚠️ The POINTER twin of `map-landing-plan.md` §4 #37, found by an accessibility lens on the
      // Escape fix. A press inside a dialog from outside the pane — a row in a sheet,
      // its close button, its backdrop — is neither inside `rootRef` nor inside the map frame, so
      // it satisfied both tests above and dismissed this surface INVISIBLY behind that dialog.
      // Exactly what §4 #37 describes for `Escape`, on the other input device. Fixed here rather
      // than at each of the eight call sites, for the same reason the Escape rule reads one shared
      // predicate: one rule, one place.
      if (foreignModalOverPaneOf(rootRef.current)) return;
      onDismissRef.current();
    }
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, [open, enabled, rootRef]);
}
