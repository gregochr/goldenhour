import { DRIVE_TIME_TIERS } from '../../components/map/FiltersPopover.jsx';

/** Prototype: lifted from MapView by the shape codemod. */
export function buildDoorLensState({
  doorStateOut, filterActiveCount, findOut, jumpsOut, mapPaneRef, mapScreen, props, ratingsOut, reachOut,
  scopeOut,
}) {
  const {
    activeTypeFilters, darkSkyFilter, effectiveDriveTimeFilter, filters, focusLensNames, minStars,
    setDriveTimeFilter,
  } = reachOut;
  const { clearDoorLens, resetToMyArea } = jumpsOut;
  const { findAreaShown } = findOut;
  const { getRatingForLocation, visibleLocations } = ratingsOut;
  const { jumpFitOverride } = scopeOut;
  const { locations } = props;
  const { planDoor } = doorStateOut;
  /**
   * The breadcrumb's lens clauses for the door's temporary lenses - LIVE claims, recomputed from the
   * state in force (the breadcrumb's own rule: move the filter after landing and its clause goes).
   * The spot count is the pool actually drawn, not the size of the set the door named, so "showing 4
   * spots" cannot outrun the reader's other filters.
   */
  const doorLensClauses = [];
  // What the door CARRIED and still holds (the retired breadcrumb's three carry clauses, one-screen-plan.md D12): each is
  // recomputed from the state in force against what the door carried, so move the floor after landing and its clause goes.
  const doorCarryClauses = [];
  // Whether the door still narrows the map by something the Filters count does not already hold (its named spots, or the
  // region it jumped to): one more on the Filters badge, so a narrowing is never silent (the doors plan's rule).
  let doorLensStanding = false;
  if (planDoor) {
    if (planDoor.minRating != null && minStars === planDoor.minRating) doorCarryClauses.push(`${planDoor.minRating}★+`);
    if (planDoor.limitMinutes != null && effectiveDriveTimeFilter === planDoor.limitMinutes) {
      const tier = DRIVE_TIME_TIERS.find(([minutes]) => minutes === planDoor.limitMinutes);
      if (tier) doorCarryClauses.push(`within ${tier[1]}`);
    }
    if (planDoor.region && jumpFitOverride?.regionName === planDoor.region) {
      doorCarryClauses.push(planDoor.region);
      doorLensStanding = true;
    }
  }
  if (planDoor) {
    // An area picked in Find owns the named-spot lens while its chip stands: the door's breadcrumb must not describe it.
    if (focusLensNames && !findAreaShown) {
      doorLensStanding = true;
      const shown = visibleLocations.length;
      const named = focusLensNames.size;
      if (shown > 0) {
        doorLensClauses.push(`showing ${shown} ${shown === 1 ? 'spot' : 'spots'}`);
      } else {
        // Never "showing 0 spots": say WHY the named set draws nothing - none of it is rated for the
        // window on screen, or some is and the reader's own filters hold it back.
        const anyRated = locations.some((l) => focusLensNames.has(l.name) && getRatingForLocation(l) != null);
        if (named === 1) {
          doorLensClauses.push(anyRated ? 'the named spot is hidden by your filters' : 'the named spot is not rated for this day');
        } else {
          doorLensClauses.push(anyRated
            ? `none of the ${named} named spots passes your filters`
            : `none of the ${named} named spots is rated for this day`);
        }
      }
    }
    if (planDoor.darkSky && darkSkyFilter) doorLensClauses.push('dark-sky spots');
    if (planDoor.filterAction && activeTypeFilters.has(planDoor.filterAction)) {
      doorLensClauses.push(
        planDoor.filterAction === 'SEASCAPE' ? 'coastal spots' : `${planDoor.filterAction.toLowerCase()} spots`,
      );
    }
  }
  /** What the door's one Clear lifts: five resets in the retired breadcrumb's order (see {@code doorLens}). */
  function liftDoorLens() {
    filters.resetMinStars();
    setDriveTimeFilter(0);
    resetToMyArea();
    clearDoorLens();
  }
  /**
   * What the door narrowed the map by, in words, for the Filters popover's own row (Fell F5f: the old lens note's text,
   * moved; the badge counts it). One control, five resets in the retired breadcrumb's order (the sixth, the origin, has
   * its own ⌂ in the header): the rating floor, the reach tier, the scope, then the door's temporary lenses. Door-sourced
   * only.
   */
  const doorLens = planDoor && (doorLensClauses.length > 0 || doorCarryClauses.length > 0)
    ? {
      text: doorCarryClauses.length > 0
        ? `Carrying ${[...doorCarryClauses, ...doorLensClauses].join(' · ')}`
        : doorLensClauses.join(' · ').replace(/^./, (first) => first.toUpperCase()),
      onClear: () => {
        liftDoorLens();
        // The row unmounts under the press: focus goes to the view's title, never to <body>. (The Filters panel
        // then moves it to its own first control: `FiltersPopover`.)
        if (mapScreen?.focusTitle) mapScreen.focusTitle();
        else mapPaneRef.current?.focus({ preventScroll: true });
      },
    }
    : null;
  /** The Filters count as the reader sees it: their filters, plus one while a door's named spots or region still narrow. */
  const filterActiveCountWithDoor = filterActiveCount + (doorLens && doorLensStanding ? 1 : 0);

  return { doorLens, filterActiveCountWithDoor, liftDoorLens };
}