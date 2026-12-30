import { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { useMap } from 'react-leaflet';
import { chromeBottom, restingPeek } from '../../hooks/useSheetPan.js';
import { isBookShape, sheetShape } from '../../utils/sheetShape.js';
import { COMPACT_QUERY, PHONE_QUERY } from '../../utils/phoneLayout.js';
import { matchesNow } from '../../hooks/useMediaQuery.js';
import {
  placeSheetPan, sheetCover, SHEET_FIRST_VIEW_MIN, SPLIT_FIRST_VIEW_MIN,
} from '../../utils/placeSheet.js';

/** How long after the last window resize the new layout is taken to have settled, ms. */
export const SHAPE_SETTLE_MS = 400;

const sizeKey = () => `${window.innerWidth}x${window.innerHeight}`;

/** The window's shape and orientation as one string: a change of it moves the place card. */
function shapeKey() {
  const { innerWidth: width, innerHeight: height } = window;
  return `${matchesNow(PHONE_QUERY)}|${sheetShape(width, height) === 'split'}|${isBookShape(width, height)}|${matchesNow(COMPACT_QUERY)}|${height >= width}`;
}

/**
 * The pan that brings the place clear of the card, null when it already is, or undefined when the map cannot say. A sheet
 * in its full view covers the map whatever is done, so the place is put where its first view would leave it in sight.
 */
function panToClear(map, place) {
  const container = map.getContainer?.();
  if (!container?.offsetWidth || typeof map.latLngToContainerPoint !== 'function') return undefined;
  const card = document.querySelector('[data-testid="map-callout"]');
  if (!card) return undefined;
  const size = map.getSize();
  const frame = container.getBoundingClientRect();
  const box = card.getBoundingClientRect();
  const clear = { x: size.x, y: size.y };
  if (card.getAttribute('data-variant') === 'panel') clear.x = box.left - frame.left;
  else if (card.getAttribute('data-view') === 'full') {
    const split = sheetShape(window.innerWidth, window.innerHeight) === 'split' ? window.innerHeight : 0;
    // Outside the split, the stylesheet raises the floor under some first views (`--wf-psheet-roomy`).
    const roomy = Number.parseFloat(getComputedStyle(card).getPropertyValue('--wf-psheet-roomy'));
    const warned = card.querySelector('[data-testid="map-callout-warnings"]');
    const splitFloor = warned ? SHEET_FIRST_VIEW_MIN : SPLIT_FIRST_VIEW_MIN;
    const floor = split ? splitFloor : roomy || SHEET_FIRST_VIEW_MIN;
    clear.y = size.y - sheetCover(size.y, restingPeek(container), 0, split, floor);
  } else clear.y = box.top - frame.top;
  const by = placeSheetPan({
    point: map.latLngToContainerPoint([place.lat, place.lon]), size: clear, cover: 0, top: chromeBottom(container),
  });
  // The map pans by whole pixels, so a place it has brought in can rest a fraction of one out. Where little room is left
  // the clear area is a single line, and that fraction would read as covered: never panned back after the next fold.
  return by && Math.abs(by[0]) < 1 && Math.abs(by[1]) < 1 ? null : by;
}

/**
 * Keeps the selected place in sight across a change of the window's shape or orientation (a folding phone opened, closed
 * or turned; `foldable-layout-plan.md` §6). Whether the place was clear of the card is noted while the window holds still;
 * if it was, and the new layout leaves it covered or off the map, the map is panned. A place the reader had panned away
 * stays away, and an ordinary resize moves nothing.
 *
 * @param {object} props
 * @param {?{lat: number, lon: number, name: string}} [props.place] the selected place
 * @param {?function(): void} [props.onMove] called just before the map is moved
 */
export default function KeepPlaceClear({ place = null, onMove = null }) {
  const map = useMap();
  const latest = useRef({ place, onMove });
  const wasClear = useRef(true);
  useEffect(() => { latest.current = { place, onMove }; });
  // A newly selected place is brought into view by its card: it counts as clear until a move says otherwise.
  useEffect(() => { wasClear.current = true; }, [place?.name]);

  useEffect(() => {
    if (typeof map?.on !== 'function') return undefined;
    let shape = shapeKey();
    let crossed = false;
    let timer = 0;
    let size = sizeKey();
    const look = () => {
      // Until a resize has settled the frame is neither the old layout's nor the new one's, even back at an old size.
      if (!latest.current.place || timer || size !== sizeKey()) return;
      const by = panToClear(map, latest.current.place);
      if (by !== undefined) wasClear.current = by === null;
    };
    // Twice: the map and the card go on settling after the first pan (a late size change shifts the place again).
    const settle = (again) => {
      timer = 0;
      size = sizeKey();
      shape = shapeKey();
      if (crossed && wasClear.current && latest.current.place) {
        map.invalidateSize?.({ animate: false });
        const by = panToClear(map, latest.current.place);
        if (by) {
          latest.current.onMove?.();
          // Not animated: an animation can be cut off by the next move of a map still settling.
          map.panBy(by, { animate: false });
        }
        if (again) {
          timer = setTimeout(() => settle(false), SHAPE_SETTLE_MS);
          return;
        }
      }
      crossed = false;
      look();
    };
    // The reader takes the map: whatever was still owed to the change is dropped.
    const onDrag = () => {
      clearTimeout(timer);
      timer = 0;
      crossed = false;
      size = sizeKey();
      shape = shapeKey();
    };
    const onResize = () => {
      if (shapeKey() !== shape) crossed = true;
      clearTimeout(timer);
      timer = setTimeout(() => settle(true), SHAPE_SETTLE_MS);
    };
    map.on('moveend zoomend', look);
    map.on('dragstart', onDrag);
    window.addEventListener('resize', onResize);
    return () => {
      clearTimeout(timer);
      map.off('moveend zoomend', look);
      map.off('dragstart', onDrag);
      window.removeEventListener('resize', onResize);
    };
  }, [map]);
  return null;
}

KeepPlaceClear.propTypes = {
  place: PropTypes.shape({ lat: PropTypes.number, lon: PropTypes.number, name: PropTypes.string }),
  onMove: PropTypes.func,
};
