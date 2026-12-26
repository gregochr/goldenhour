import { useEffect } from 'react';
import { land, load } from '../utils/heatField.js';

/**
 * Fetches the vendored UK land geometry the clip and the coastline stroke both need
 * (map-tab-v2-plan.md §3 P4). `load()` shares one in-flight promise with every other caller
 * (see its own doc comment), so mounting this alongside the Plan tab's thumbnails costs nothing
 * extra, and calling it again on a remount is free once the topology has already resolved.
 *
 * <p>A rejection is logged and swallowed, never rethrown: the field already paints unclipped, so
 * a permanent blank would be the wrong failure mode for geometry that is cosmetic to the rest of
 * the tab, not load-bearing.
 *
 * <p>{@code alreadyLoaded} mirrors {@code useHeatCanvas}'s own identical guard on its
 * {@code requiresLand} path: {@code load()} resolves immediately when the Plan tab (or an
 * earlier mount of this same component) has already fetched the topology, and repainting again
 * in that case would be a doubled paint on every mount after the first, of a clip the FIRST
 * paint already had — {@code landMask.get()} reads {@code land()} itself, so nothing was
 * missing.
 *
 * @param {{invalidate: Function}} landMask the clip's cache, dropped when the topology arrives
 * @param {Function} repaintNow the canvas host's un-throttled repaint
 */
export function useLandUpgrade(landMask, repaintNow) {
  useEffect(() => {
    let cancelled = false;
    const alreadyLoaded = land() != null;
    load()
      .then(() => {
        if (cancelled || alreadyLoaded) return;
        // The cache is keyed on zoom, and the topology arriving does not change the zoom — so
        // without this the clip would stay absent until the reader's next pan or zoom.
        landMask.invalidate();
        repaintNow();
      })
      .catch((err) => {
        console.error('[MapHeatLayer] land geometry failed to load; the field stays unclipped', err);
      });
    return () => { cancelled = true; };
  }, [landMask, repaintNow]);
}
