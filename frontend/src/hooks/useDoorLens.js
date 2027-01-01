import { FLOORS, floorLabel, normaliseFloor } from '../utils/ratingFace.js';
import { useEffect, useRef, useState } from 'react';
import {
  doorFocusNames, doorLensPlan, doorLensScope, selectionAfterDoorLens,
} from '../utils/mapDoorPlans.js';
import { DRIVE_TIME_TIERS } from '../components/map/FiltersPopover.jsx';

/** The record of a door lens that is not standing. New sets on every call. */
function noDoorLens() {
  return { active: false, before: { types: new Set(), dark: false }, doorTypes: new Set(), doorDark: false };
}

/** A copy of {@code set} with {@code type} switched the other way. */
function flipped(set, type) {
  const next = new Set(set);
  if (next.has(type)) {
    next.delete(type);
  } else {
    next.add(type);
  }
  return next;
}

/**
 * The reader's subject filters and dark-sky toggle with the standing door's lens taken off, or null when no door lens
 * is standing. Subjects: what the reader had before the door, plus anything they added since, minus the door's own.
 * Dark sky: put back to what it was, if the door is what switched it on.
 */
function filtersWithoutDoor(applied, activeTypeFilters, darkSkyFilter) {
  if (!applied.active) return null;
  // Always (snapshot UNION what is on screen minus the door's own): every reader removal under the
  // lens is already forgotten from the snapshot and every reader addition is on screen. States:
  // the door added a type the reader lacked (dropped), one they had (kept), the reader removed a
  // door type while other reader types stayed hidden (the hidden ones return), the reader added
  // one (kept), and a dark-only door with subjects visible (no door types, so the union is the
  // snapshot plus the screen, with no duplicates, since it is a Set).
  const types = new Set(applied.before.types);
  activeTypeFilters.forEach((t) => { if (!applied.doorTypes.has(t)) types.add(t); });
  return {
    types,
    dark: applied.doorDark ? applied.before.dark : darkSkyFilter,
  };
}

/**
 * The rule the door's filter lens keeps: <b>a door's lens is undone by removing only what the door
 * itself added; nothing a reader did under the door is ever undone.</b> This is its one home, and
 * every mutator of {@code activeTypeFilters} / {@code darkSkyFilter} reports here (or ends the lens):
 * <ul>
 *   <li>a reader REMOVING subject {@code types} or switching dark sky off ({@code dark}) forgets them
 *       in the snapshot ({@code before}) AND in the door's own set ({@code doorTypes} /
 *       {@code doorDark}), so a later restore can neither bring them back nor take them off again.
 *       It NEVER deactivates the lens: the door may have hidden filters the reader never touched
 *       (the snapshot's other subjects), and those must still come back. Only the door effect
 *       re-seeding, {@code clearDoorLens} or {@code endDoorFilterLens} ends it. A type the door
 *       hid cannot be removed by the reader (it is not on screen), so a removal is always of a
 *       type that was visible, and is forgotten from the snapshot as well;</li>
 *   <li>a reader ADDING a filter or switching dark sky on needs nothing: the restore already keeps
 *       whatever the reader added since ({@code filtersWithoutDoor});</li>
 *   <li>"Clear all" and a legacy handoff replace the whole filter state, so they END the lens
 *       ({@code endDoorFilterLens}); the door effect and {@code clearDoorLens} re-seed or reset it
 *       themselves.</li>
 * </ul>
 * Copies, never mutates, the sets: {@code before.types} can be the very Set React holds as state.
 *
 * @param {object} applied the record
 * @param {{types?: string[], dark?: boolean}} removed what the reader just took off
 * @returns {object} the record without them; the same record when no lens stands
 */
function recordWithout(applied, { types = [], dark = false }) {
  if (!applied.active) return applied;
  const beforeTypes = new Set(applied.before.types);
  const doorTypes = new Set(applied.doorTypes);
  types.forEach((t) => { beforeTypes.delete(t); doorTypes.delete(t); });
  const doorDark = dark ? false : applied.doorDark;
  return {
    active: true,
    before: { types: beforeTypes, dark: dark ? false : applied.before.dark },
    doorTypes,
    doorDark,
  };
}

/**
 * The plan door's filter lens: the last plan door, the record of what it applied, and every writer that record has to
 * hear from. Call it above `usePlanDoor`, which applies the lens; {@link useDoorLensLifetime} ends it and
 * {@link buildDoorLens} words it.
 *
 * @param {object} args
 * @param {?object} args.planHandoff the handoff the pane hands over
 * @param {Array<object>} args.locations the full roster
 * @param {function} args.setSelectedLocationName the selection's setter
 * @param {function} args.setFocusLensNames the named-spot lens's setter
 * @param {function} args.setWarnFilter the warning lens's setter
 * @param {object} args.filters `useMapFilters`' object
 * @param {boolean} args.words whether the window on screen speaks words ({@code speaksWords})
 * @returns {{planDoor: ?object, dropPlanDoor: function, appliedDoorLensRef: {current: object},
 *   applyDoorFilterLens: function, clearDoorLens: function, endDoorFilterLens: function, toggleTypeFilter: function,
 *   toggleDarkSky: function}} `planDoor` is null once a Clear has dropped it
 */
export function useDoorLens({
  planHandoff, locations, setSelectedLocationName, setFocusLensNames, setWarnFilter, filters,
}) {
  const { activeTypeFilters, darkSkyFilter, setActiveTypeFilters, setDarkSkyFilter } = filters;
  /**
   * The last PLAN-sourced door, held apart from the latest handoff (overlay convergence C4, scope
   * call S1). A map-sourced handoff - the aurora banner pressed ON this tab - is "a window change and nothing more": it must not unmount the breadcrumb or end the
   * lens the last door applied while the floor, reach tier, scope and origin that door named stay in
   * force. So the breadcrumb, its clauses and the lens's lifetime follow THIS, and a new plan door
   * replaces it. Set during render (the nonce is the trigger) so the strip mounts in the commit the
   * door arrives in, as it did when it read `planHandoff` directly.
   */
  const [planDoor, setPlanDoor] = useState(null);
  if (planHandoff?.source === 'plan' && planHandoff.nonce !== planDoor?.nonce) {
    setPlanDoor(planHandoff);
  } else if (planHandoff == null && planDoor != null) {
    setPlanDoor(null);
  }
  /**
   * The door's subject / dark-sky lens, as the bookkeeping that undoes it exactly: `active` (a door
   * switched either on), `before` (the READER's subject filters and dark-sky toggle at the moment the
   * door applied it) and `doorTypes` / `doorDark` (what the door itself switched on). Undoing is
   * (before UNION whatever the reader added since) minus the door's own - never a blanket reset, so
   * a filter the reader set themselves comes back as they left it. A ref: bookkeeping for the door
   * effect and two handlers, not something a render reads.
   */
  const appliedDoorLensRef = useRef(noDoorLens());

  /**
   * The reader's filters with the standing door's lens taken off, or null when no door lens is standing
   * ({@link filtersWithoutDoor}). A plain function reading this render's state, like {@code clearDoorLens}.
   */
  function restoredDoorFilters() {
    return filtersWithoutDoor(appliedDoorLensRef.current, activeTypeFilters, darkSkyFilter);
  }

  /**
   * The door's temporary lens: a spot set (`focusNames`), the subject filter (`filterAction`) and the dark-sky
   * toggle. Each is ABSENT unless the door asked, and the previous door's filter lens is undone first (never a filter
   * the reader set themselves), so a plain door after a coastal one lands on the field whole and the breadcrumb never
   * names less than is in force. ⚠️ The legacy path also opened the Filters popover to show what it had set; the
   * breadcrumb names the lens now, and a popover over the landing callout would hide the thing the door was for.
   *
   * <p>A selection outside the incoming lens is cleared: `selectedLoc` resolves off the FULL roster and
   * `labelSpots` re-appends the selection, so a location selected before the door would otherwise stay as a pin, a
   * label and an open callout while the breadcrumb and the field describe only the focused set. A selection INSIDE
   * the lens survives. Cleared the way every other deselect here is (`setSelectedLocationName(null)`, as the
   * background click and the `askWindow` effect do), so the callout leaves by its existing route. The door's own
   * `locationName`, applied after, then selects afresh. A wider pool (the lens cleared) cannot orphan a selection,
   * so `clear` needs no such rule.
   *
   * @param {object} door the plan handoff
   */
  function applyDoorFilterLens(door) {
    // The previous door's lens is undone to what the reader had, and THAT is the base this door's own lens (if any)
    // goes on top of and is snapshotted against.
    const base = restoredDoorFilters() ?? { types: activeTypeFilters, dark: darkSkyFilter };
    const plan = doorLensPlan(door, base);
    setActiveTypeFilters(plan.types);
    setDarkSkyFilter(plan.dark);
    appliedDoorLensRef.current = plan.applied;
    setFocusLensNames(doorFocusNames(door));
    const scope = doorLensScope(door);
    if (scope.lensNames || scope.lensPoints) {
      setSelectedLocationName((prev) => selectionAfterDoorLens(prev, scope, locations));
    }
  }

  /** Forgets the record: nothing of the snapshot is ever restored afterwards. */
  function forgetLens() {
    appliedDoorLensRef.current = noDoorLens();
  }

  /**
   * A Clear drops the door itself, so none of its words can stand (a floor that is the default) or come back (a
   * subject the reader switches on by hand). Only the words and the badge's one follow it: the window, the place and
   * everything else the door did stay, and they read `planHandoff`. The nonce is kept, so the same handoff is not
   * taken up again; the next door has its own.
   */
  function dropPlanDoor() {
    setPlanDoor((door) => door && { nonce: door.nonce, dropped: true });
  }

  /** "Clear all": the door's filter lens ends and the door is dropped, whether or not its words are showing. */
  function endDoorFilterLens() {
    forgetLens();
    dropPlanDoor();
  }

  /**
   * The breadcrumb's `clear` for the door's TEMPORARY lenses (overlay convergence C1): the named
   * spot set, and the subject filter / dark-sky toggle the door switched on - exactly those, never a
   * filter the reader set themselves (`appliedDoorLensRef` records what the door applied). With the
   * rating, reach, scope and origin resets the breadcrumb already makes, this is what restores the
   * field whole.
   */
  function clearDoorLens() {
    setFocusLensNames(null);
    setWarnFilter(null);
    const restored = restoredDoorFilters();
    if (restored) {
      setActiveTypeFilters(restored.types);
      setDarkSkyFilter(restored.dark);
    }
    forgetLens();
  }

  /** Reports what the reader just took off to the record ({@link recordWithout}). */
  function forgetDoorFilters(removed) {
    appliedDoorLensRef.current = recordWithout(appliedDoorLensRef.current, removed);
  }

  /** A place type switched on or off, reporting a switch-OFF to {@link forgetDoorFilters}. */
  function toggleTypeFilter(type) {
    if (activeTypeFilters.has(type)) forgetDoorFilters({ types: [type] });
    setActiveTypeFilters((prev) => flipped(prev, type));
  }

  /** The dark-sky toggle every surface shares, reporting a switch-OFF to {@link forgetDoorFilters}. */
  function toggleDarkSky() {
    if (darkSkyFilter) forgetDoorFilters({ dark: true });
    filters.toggleDarkSky();
  }

  return {
    planDoor: planDoor?.dropped ? null : planDoor, dropPlanDoor, appliedDoorLensRef, applyDoorFilterLens,
    clearDoorLens, endDoorFilterLens, toggleTypeFilter, toggleDarkSky,
  };
}

/**
 * The lens's lifetime. The call sits where the effect sat in `MapView`, after the landing effect, so the effects keep
 * their order.
 *
 * <p>A lens's lifetime is its plan door's. The breadcrumb that names the lenses follows the last
 * `source: 'plan'` door (`planDoor`), so a `source: 'map'` handoff (the
 * aurora banner pressed on this tab) leaves both the strip and the lens standing - it changes the window
 * (and selects and flies to the place it names, if any) but never touches the lens, floor, reach,
 * scope or breadcrumb. What ends the lens is the handoff WITHDRAWN (the pane hands none, so `planHandoff`
 * goes null): the strip is gone with it and so is the only way to lift the lens, and left standing
 * it would be the silent narrowing plan 4 #3 forbids.
 *
 * @param {object} args the handoff, what stands (the named spots, the warning, the record) and `clearDoorLens`
 */
export function useDoorLensLifetime({ planHandoff, focusLensNames, warnFilter, appliedDoorLensRef, clearDoorLens }) {
  useEffect(() => {
    if (planHandoff?.source === 'plan' || planHandoff?.source === 'map') return;
    if (!focusLensNames && !appliedDoorLensRef.current.active && warnFilter == null) return;
    void (async () => clearDoorLens())();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planHandoff?.source, planHandoff?.nonce]);
}

/** The door's subject filter in words. */
function subjectWords(filterAction) {
  return filterAction === 'SEASCAPE' ? 'coastal spots' : `${filterAction.toLowerCase()} spots`;
}

/**
 * What the door CARRIED and still holds (the retired breadcrumb's three carry clauses, one-screen-plan.md D12): each is
 * recomputed from the state in force against what the door carried, so move the floor after landing and its clause goes.
 * `standing` is whether the region the door jumped to still narrows the map.
 */
function carryClauses({
  planDoor, minStars, words, effectiveDriveTimeFilter, jumpFitOverride,
}) {
  const clauses = [];
  // A door's floor of Any narrowed nothing, so it has no words.
  const floor = planDoor.minRating == null ? FLOORS[0] : normaliseFloor(planDoor.minRating);
  if (floor > FLOORS[0] && minStars === floor) {
    clauses.push(floorLabel(planDoor.minRating, words));
  }
  if (planDoor.limitMinutes != null && effectiveDriveTimeFilter === planDoor.limitMinutes) {
    const tier = DRIVE_TIME_TIERS.find(([minutes]) => minutes === planDoor.limitMinutes);
    if (tier) clauses.push(`within ${tier[1]}`);
  }
  const standing = Boolean(planDoor.region) && jumpFitOverride?.regionName === planDoor.region;
  if (standing) clauses.push(planDoor.region);
  return { clauses, standing };
}

/**
 * The words for a named spot set that draws nothing. Never "showing 0 spots": say WHY - none of it is rated for the
 * window on screen, or some is and the reader's own filters hold it back.
 */
function noneDrawnWords({ named, anyRated }) {
  if (named === 1) {
    return anyRated ? 'the named spot is hidden by your filters' : 'the named spot is not rated for this day';
  }
  return anyRated
    ? `none of the ${named} named spots passes your filters`
    : `none of the ${named} named spots is rated for this day`;
}

/**
 * The words for the named spot set. The spot count is the pool actually drawn, not the size of the set the door named,
 * so "showing 4 spots" cannot outrun the reader's other filters.
 */
function namedSpotWords({
  focusLensNames, visibleLocations, locations, getRatingForLocation, isRuledOutLocation,
}) {
  const shown = visibleLocations.length;
  if (shown > 0) return `showing ${shown} ${shown === 1 ? 'spot' : 'spots'}`;
  // A place the weather ruled out is hidden by the filters as a rated Poor is, never "not rated".
  const anyRated = locations.some((l) => focusLensNames.has(l.name)
    && (getRatingForLocation(l) != null || isRuledOutLocation(l)));
  return noneDrawnWords({ named: focusLensNames.size, anyRated });
}

/**
 * The breadcrumb's lens clauses for the door's temporary lenses - LIVE claims, recomputed from the state in force (the
 * breadcrumb's own rule: move the filter after landing and its clause goes). `standing` is whether the named spots
 * still narrow the map.
 */
function lensClauses({ planDoor, spots, filters }) {
  const clauses = [];
  // An area picked in Find owns the named-spot lens while its chip stands: the door's breadcrumb must not describe it.
  const standing = Boolean(spots.focusLensNames) && !spots.findAreaShown;
  if (standing) clauses.push(namedSpotWords(spots));
  if (planDoor.darkSky && filters.darkSkyFilter) clauses.push('dark-sky spots');
  if (planDoor.filterAction && filters.activeTypeFilters.has(planDoor.filterAction)) {
    clauses.push(subjectWords(planDoor.filterAction));
  }
  return { clauses, standing };
}

/** The line the two sets of clauses make, or none. */
function lensText(carried, lensed) {
  if (carried.length > 0) return `Carrying ${[...carried, ...lensed].join(' · ')}`;
  return lensed.join(' · ').replace(/^./, (first) => first.toUpperCase());
}

/**
 * What the door narrowed the map by, in words, for the Filters popover's own row (Fell F5f: the old lens note's text,
 * moved; the badge counts it). One control, five resets in the retired breadcrumb's order (the sixth, the origin, has
 * its own ⌂ in the header): the rating floor, the reach tier, the scope, then the door's temporary lenses. Door-sourced
 * only. A plain builder, called below `MapView`'s early return.
 *
 * <p>`doorLensStanding` is whether the door still narrows the map by something the Filters count does not already hold
 * (its named spots, or the region it jumped to): one more on the Filters badge, so a narrowing is never silent (the
 * doors plan's rule).
 *
 * @param {object} args
 * @param {?object} args.planDoor the last plan door, null once dropped
 * @param {function} args.dropPlanDoor drops it
 * @param {object} args.filters `useMapFilters`' object
 * @param {{effectiveDriveTimeFilter: number, setDriveTimeFilter: function}} args.drive the reach tier
 * @param {{jumpFitOverride: ?object, resetToMyArea: function}} args.scope what the map is framed to
 * @param {object} args.spots the named set and what it draws: `focusLensNames`, `findAreaShown`, `visibleLocations`,
 *     `locations` and `getRatingForLocation`
 * @param {function} args.clearDoorLens the temporary lenses' own clear
 * @param {{mapScreen: ?object, mapPaneRef: {current: ?HTMLElement}}} args.focus where focus goes after Clear
 * @returns {{doorLens: ?{text: string, onClear: function}, doorLensStanding: boolean, liftDoorLens: function,
 *   dropDoorOnNight: function}}
 */
export function buildDoorLens({
  planDoor, dropPlanDoor, filters, words, drive, scope, spots, clearDoorLens, focus,
}) {
  /** What the door's one Clear lifts: five resets in the retired breadcrumb's order (see {@code doorLens}), then the door. */
  function liftDoorLens() {
    // A show-all door wrote no saved filter, so clearing it writes none either.
    if (!planDoor?.showAll) {
      filters.resetMinStars();
      drive.setDriveTimeFilter(0);
    }
    scope.resetToMyArea();
    clearDoorLens();
    dropPlanDoor();
  }
  /**
   * A night's "Clear all" drops the door, and everything it brought, whether or not its words are showing: a floor or
   * tier moved since landing hides its clause, but a reset can bring the value (and so the words) straight back. The
   * caller resets the floor, drive and dark sky; this puts the reader's own subjects back without the door's types,
   * lifts the door's spots and takes down the region it jumped to. A scope the reader chose is left alone, and so is an
   * area picked in Find, which ended the door's lens when it took over the named spots.
   */
  function dropDoorOnNight() {
    if (!planDoor) return;
    if (planDoor.region && scope.jumpFitOverride?.regionName === planDoor.region) scope.resetToMyArea();
    if (!spots.findAreaShown) clearDoorLens();
    dropPlanDoor();
  }
  if (!planDoor) return { doorLens: null, doorLensStanding: false, liftDoorLens, dropDoorOnNight };
  const carried = carryClauses({
    planDoor,
    minStars: filters.minStars,
    words,
    effectiveDriveTimeFilter: drive.effectiveDriveTimeFilter,
    jumpFitOverride: scope.jumpFitOverride,
  });
  const lensed = lensClauses({ planDoor, spots, filters });
  const doorLensStanding = carried.standing || lensed.standing;
  if (carried.clauses.length === 0 && lensed.clauses.length === 0) {
    return { doorLens: null, doorLensStanding, liftDoorLens, dropDoorOnNight };
  }
  const doorLens = {
    text: lensText(carried.clauses, lensed.clauses),
    onClear: () => {
      liftDoorLens();
      // The row unmounts under the press: focus goes to the view's title, never to <body>. (The Filters panel
      // then moves it to its own first control: `FiltersPopover`.)
      if (focus.mapScreen?.focusTitle) focus.mapScreen.focusTitle();
      else focus.mapPaneRef.current?.focus({ preventScroll: true });
    },
  };
  return { doorLens, doorLensStanding, liftDoorLens, dropDoorOnNight };
}
