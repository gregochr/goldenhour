import { useMemo, useRef, useState } from 'react';
import { isGatedIn } from '../utils/pickScope.js';
import { hiddenByFilters, lensCoverage } from '../utils/warningLens.js';

/**
 * The warning lens's own state (weather-warnings-plan.md section 16.6). Its readers are {@link useWarningLensFacts} below and the
 * lens code in `MapView`, each called further down `MapView` where its code was.
 *
 * @returns {{warnFilter: ?object, setWarnFilter: function, warnFocusRef: {current: boolean},
 *     warnStripRef: {current: ?HTMLElement}}} the lens, its setter, and the strip's one-shot focus
 */
export function useWarningLensState() {
  /**
   * The warning lens (weather-warnings-plan.md section 16.6, WW3): the one Met Office warning whose places are picked out
   * on the map, as {@code {warningId, regionId, pending, targetId?, doorNonce?}}, or null. Its OWN state: never
   * {@code focusLensNames} (that lens narrows the heat field, unhides stand-down and unrated places, and is Find's),
   * and not a dialog (no Back layer, no url form, so one Back closes the map and the lens together). {@code pending}
   * holds the entry (the window step and the camera fit) until the window the warning applies to is on screen.
   */
  const [warnFilter, setWarnFilter] = useState(null);
  // Focus moves to the strip once, on the press that turned the lens on from the warning row.
  const warnFocusRef = useRef(false);
  const warnStripRef = useRef(null);
  return { warnFilter, setWarnFilter, warnFocusRef, warnStripRef };
}

/**
 * What the lens says about the warning it picks out, read from the live polled warning on every render: the covered
 * places, whether it applies to the window on screen, and how many covered places the reader's own filters hide.
 *
 * @param {object} args the lens, the served and applying warnings, the roster, the places drawn and the three answers
 *     about a place (rating, stood down, gated)
 * @returns {{lensWarning: ?object, warnCoverage: ?object, warnApplies: boolean, warnCovered: ?Set<string>,
 *     warnHidden: number, warnHiddenById: Map}} the facts
 */
export function useWarningLensFacts({
  warnFilter, mapServed, mapWarnings, mapWarningsApply, locations, visibleLocations, getRatingForLocation,
  isStandDownLocation, activeStates,
}) {
  // ── The warning lens, read from the LIVE polled warning on every render (never captured at entry) ──
  const lensWarning = warnFilter
    ? (mapServed.warnings.find((w) => w.warningId === warnFilter.warningId) ?? null) : null;
  const lensRegionId = warnFilter?.regionId;
  const warnCoverage = useMemo(
    () => (lensWarning ? lensCoverage({ warning: lensWarning, regionId: lensRegionId, locations }) : null),
    [lensWarning, lensRegionId, locations],
  );
  const warnApplies = lensWarning != null && mapWarningsApply
    && mapWarnings.some((w) => w.warningId === lensWarning.warningId);
  // The fade, the chips' `warnIn` and the List's split are only while the warning applies to the window on screen: a
  // warning "not in force at this sunrise or sunset" fades nothing and splits nothing, and the strip alone says so.
  const warnCovered = warnApplies ? (warnCoverage?.names ?? null) : null;
  // Covered places the reader's own filters hide (star floor, drive, dark sky, Find area, subject): the strip's
  // "M hidden by filters". Never a place held back for the role or not rated, and never named a filter.
  const warnHidden = useMemo(() => (warnCoverage
    ? hiddenByFilters({
      locations,
      coveredIds: warnCoverage.ids,
      drawnNames: new Set(visibleLocations.map((l) => l.name)),
      ratingOf: getRatingForLocation,
      isStoodDown: isStandDownLocation,
      isGated: (loc) => isGatedIn(activeStates, loc),
    }) : 0), [warnCoverage, locations, visibleLocations, getRatingForLocation, isStandDownLocation, activeStates]);
  // Every warning's own "hidden by filters" count, for the Where row's "23 places · 5 hidden" (WG2): the same function
  // the strip's number comes from, over the whole warning (a region-narrowed lens narrows the strip, never the row).
  const warnHiddenById = useMemo(() => {
    const byId = new Map();
    if (!mapWarningsApply) return byId;
    const drawnNames = new Set(visibleLocations.map((l) => l.name));
    for (const w of mapWarnings) {
      byId.set(w.warningId, hiddenByFilters({
        locations,
        coveredIds: lensCoverage({ warning: w, locations }).ids,
        drawnNames,
        ratingOf: getRatingForLocation,
        isStoodDown: isStandDownLocation,
        isGated: (loc) => isGatedIn(activeStates, loc),
      }));
    }
    return byId;
  }, [mapWarningsApply, mapWarnings, locations, visibleLocations, getRatingForLocation, isStandDownLocation, activeStates]);
  return { lensWarning, warnCoverage, warnApplies, warnCovered, warnHidden, warnHiddenById };
}
