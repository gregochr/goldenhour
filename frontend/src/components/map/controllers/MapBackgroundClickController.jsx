import PropTypes from 'prop-types';
import { useMapEvents } from 'react-leaflet';

/**
 * Deselects the current location when the reader clicks empty map — and does nothing else.
 *
 * <p>⚠️ **It no longer closes popovers**, which inverts what map-tab-v2-plan.md §3 P7 and
 * `docs/design/map-tab-v2/README.md`'s interactions table both still say ("Click map background →
 * Close menus"). Those two are stale as of map-landing L3; `docs/design/map-landing/README.md` §5
 * is the live rule. The label chips stop click propagation before it reaches the map's own `click`
 * event, so this never fires for a chip tap — only genuine empty-map ground.
 *
 * <p>⚠️ **It reacts on `click`, never on `mousedown`, and that has always been load-bearing.**
 * `click` is Leaflet's own pan-vs-tap distinction — a `mousedown` that turns into a drag never
 * fires one — so reacting on `mousedown` would clear the selection at the START of every pan.
 *
 * <p><b>Historical note, kept because it explains a `mousedown` handler that is no longer here.</b>
 * Until map-landing L3 this controller also closed whichever map popover was open, and did so under
 * an ordering rule (map-tab-v2-plan.md §3 P9, whose own words are "closes the callout (after
 * closing any open popover)" — the snappier "never both on one press" is this codebase's gloss and
 * appears nowhere in that document).
 * That needed a second event: the panels each close themselves on a `document`-level `mousedown`
 * which fires — and commits — before the `click` this controller answers, so a plain closure read at
 * click time already saw the popover closed and the ordering collapsed to "close everything at
 * once". A live regression, caught in the browser rather than by any test, since every test invoked
 * the captured `click` handler by hand and never alongside a real `mousedown`. It was fixed by
 * snapshotting on Leaflet's own `mousedown`, which reaches this controller before `document` does.
 *
 * <p>⚠️ L3 removed the branch that read the snapshot AND the race that made it necessary — an
 * earlier draft of this note claimed only the former, and a reviewer was right that the claim would
 * send someone to restore machinery that is no longer needed. `useOutsideDismiss` now returns early
 * for any press inside the map frame, and a Leaflet ground press IS inside it, so no panel commits
 * anything on that `mousedown` any more: a plain closure over `openMapMenu` read at `click` time
 * would now see the correct pre-press value. The timeline is only still live for a press OUTSIDE
 * the frame, which this controller never sees.
 *
 * <p><b>One layer per click, like Escape.</b> While the tide upsell popover is open (F2), the caller closes
 * ONLY the popover and does not deselect the place: a ground click is the popover's "click outside" and
 * the selection is a second layer under it.
 */
export default function MapBackgroundClickController({ onBackgroundClick }) {
  useMapEvents({
    click: () => onBackgroundClick(),
  });
  return null;
}

MapBackgroundClickController.propTypes = {
  onBackgroundClick: PropTypes.func.isRequired,
};
