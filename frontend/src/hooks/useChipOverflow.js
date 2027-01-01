import { useEffect, useLayoutEffect, useReducer, useState } from 'react';
import { MAX_CHIP_LINES } from '../components/map/mapWarningChipsModel.js';
import { PANE_ATTRIBUTES } from './useFitToFrame.js';

/** What the chips have to wrap in: the map's width, the docked place panel's and the phone's topic column. */
function widthKey(group) {
  const pane = group.closest('.wf-map-tab');
  if (!pane) return '';
  const place = getComputedStyle(pane).getPropertyValue('--wf-place-w').trim();
  return `${pane.clientWidth}|${place}|${pane.dataset.topicColumn ?? ''}`;
}

/** The lines the chips take, by their distinct top edges. */
function lineCount(group) {
  return new Set([...group.querySelectorAll('.wf-warnchip')].map((chip) => Math.round(chip.offsetTop))).size;
}

/**
 * Whether the warning chips would take more than two lines at the row's width, measured with every chip drawn. Measured
 * again only when the width or the warnings change: a new pair is drawn whole first, then judged, so it cannot loop.
 *
 * @param {{current: ?HTMLElement}} groupRef the chips' group
 * @param {string} ids the warnings' ids, joined
 * @returns {boolean} whether "+N more" applies
 */
export function useChipOverflow(groupRef, ids) {
  const [fit, setFit] = useState({ key: null, collapsed: false });
  const [sizes, remeasure] = useReducer((n) => n + 1, 0);

  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const key = `${ids}|${widthKey(group)}`;
    if (key === fit.key) return;
    // A collapsed row is drawn whole again before it is measured. Inline async wrapper, the codebase's own idiom for a
    // measurement write: it still applies in this tick, before paint.
    void (async () => {
      if (fit.collapsed) setFit({ key: null, collapsed: false });
      else setFit({ key, collapsed: lineCount(group) > MAX_CHIP_LINES });
    })();
  }, [groupRef, ids, fit, sizes]);

  useEffect(() => {
    const pane = groupRef.current?.closest('.wf-map-tab');
    if (!pane || typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(() => remeasure());
    observer.observe(pane);
    // The docked place panel and the topic column change the room without resizing the pane.
    const attributes = new MutationObserver(() => remeasure());
    attributes.observe(pane, { attributes: true, attributeFilter: PANE_ATTRIBUTES });
    return () => {
      observer.disconnect();
      attributes.disconnect();
    };
  }, [groupRef, ids]);

  return fit.key?.startsWith(`${ids}|`) === true && fit.collapsed;
}
