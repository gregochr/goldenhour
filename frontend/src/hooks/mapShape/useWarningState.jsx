import { useMapWarnings } from '../../components/map/MapWarningChips.jsx';
import { useEffect, useMemo, useState } from 'react';
import { hiddenByFilters, lensCoverage, regionWarningLines } from '../../utils/warningLens.js';
import { isGatedIn } from '../../utils/pickScope.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useWarningState({ eventsOut, fieldOut, menusOut, props, ratingsOut }) {
  const { activeMapEvent, activeMapEventId } = eventsOut;
  const { activeStates } = fieldOut;
  const { getRatingForLocation, isStandDownLocation, visibleLocations } = ratingsOut;
  const { locations, planHandoff, scoreIndex, slotIndex } = props;
  const { openWarningId, setOpenWarningId, setWarnFilter, warnFilter } = menusOut;
  /**
   * Whether the open warning's panel is actually on screen: the id still matches a warning in force for the window
   * shown. A poll that withdraws it, or a window move, makes this false while the id lingers, so the Escape rung
   * ignores it and the stale id is cleared (else the same id returning would reopen the panel by itself).
   */
  const { served: mapServed, warnings: mapWarnings, applies: mapWarningsApply } = useMapWarnings({
    event: activeMapEvent, locations, slotIndex, scoreIndex,
  });
  // ── The warning lens, read from the LIVE polled warning on every render (never captured at entry) ──
  const lensWarning = warnFilter
    ? (mapServed.warnings.find((w) => w.warningId === warnFilter.warningId) ?? null) : null;
  const warnCoverage = useMemo(
    () => (lensWarning ? lensCoverage({ warning: lensWarning, regionId: warnFilter.regionId, locations }) : null),
    [lensWarning, warnFilter?.regionId, locations],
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
  // The region labels' warning lines (WG1): only while a warning applies to the window on screen, so they come and go
  // with the warning row.
  const warnRegionLines = useMemo(
    () => (mapWarningsApply && mapWarnings.length > 0 ? regionWarningLines(mapWarnings) : null),
    [mapWarningsApply, mapWarnings],
  );
  const warningShown = openWarningId != null && mapWarningsApply
    && mapWarnings.some((w) => w.warningId === openWarningId);
  useEffect(() => {
    if (openWarningId == null || warningShown) return;
    void (async () => { setOpenWarningId(null); })();
  }, [openWarningId, warningShown]);
  const [yieldSeenRowId, setYieldSeenRowId] = useState(activeMapEventId);
  if (activeMapEventId !== yieldSeenRowId) {
    setYieldSeenRowId(activeMapEventId);
    // A warning opened in place belongs to the window it was opened on (map-warning-row-plan.md M2): another event or
    // date closes it even when the same warning still applies there.
    setOpenWarningId(null);
    // A step to a window the lens's warning does not apply to ends the lens; one it applies to keeps it. Not while
    // the entry is still choosing its window (`pending`), whose own step passes through the windows on the way.
    // The two steps a pending entry makes itself are its own (its target window, and a door's landing window); any other
    // step ends it, as it ends a settled one.
    const ownStep = warnFilter?.pending === true && (
      (warnFilter.targetId != null && warnFilter.targetId === activeMapEventId)
      || (warnFilter.doorNonce != null && planHandoff?.nonce === warnFilter.doorNonce
        && activeMapEvent?.date === planHandoff.date && activeMapEvent?.eventType === planHandoff.eventType));
    if (warnFilter && !ownStep && !warnApplies) setWarnFilter(null);
  }

  return {
    lensWarning, mapServed, mapWarnings, mapWarningsApply, warnApplies, warnCoverage, warnCovered, warnHidden,
    warnHiddenById, warnRegionLines, warningShown,
  };
}