import { EMPTY_POINTS } from '../../utils/mapViewModel.js';
import { latLngBounds } from '../../utils/heatGeometry.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapJumps({ doorStateOut, menusOut, props, reachOut, scopeOut }) {
  const {
    activeTypeFilters, darkSkyFilter, filters, setActiveTypeFilters, setDarkSkyFilter, setFocusLensNames,
  } = reachOut;
  const { appliedDoorLens } = doorStateOut;
  const {
    bumpHeatFit, heatArea, jumpFitOverride, nextJumpFitNonce, setHeatArea, setJumpFitOverride, setPicksView,
  } = scopeOut;
  const { heat } = props;
  const { setOpenMapMenu, setWarnFilter } = menusOut;
  function toggleTypeFilter(type) {
    if (activeTypeFilters.has(type)) forgetDoorFilters({ types: [type] });
    setActiveTypeFilters((prev) => {
      const next = new Set(prev);
      if (next.has(type)) {
        next.delete(type);
      } else {
        next.add(type);
      }
      return next;
    });
  }

  function handleMinStarsClick(star) {
    // Threshold control: selecting a level sets "this and above" and persists.
    filters.setMinStarsPersisted(star);
  }

  function toggleShowUnrated() {
    filters.toggleShowUnrated();
  }

  function toggleShowStandDown() {
    filters.toggleShowStandDown();
  }
  /**
   * Resets scope to My area and refits — `FiltersPopover`'s own "My area" segment button AND
   * `CentreOnHomeControl`'s `⌂` (map-tab-v2-plan.md §3 P11's reconciliation, see that component's
   * own doc) both go through this ONE function, so the two can never disagree about what "reset
   * scope" means. Clears any standing jump override first: a stale region fit must not survive a
   * reader's own, later choice to reframe by scope.
   */
  function resetToMyArea(byReader = true) {
    setJumpFitOverride(null);
    setPicksView(null);
    setHeatArea(true);
    bumpHeatFit(byReader);
  }
  /**
   * The breadcrumb's `clear` for the door's TEMPORARY lenses (overlay convergence C1): the named
   * spot set, and the subject filter / dark-sky toggle the door switched on - exactly those, never a
   * filter the reader set themselves (`appliedDoorLens` records what the door applied). With the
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
    appliedDoorLens.current = {
      active: false, before: { types: new Set(), dark: false }, doorTypes: new Set(), doorDark: false,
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
   *       whatever the reader added since ({@code restoredDoorFilters});</li>
   *   <li>"Clear all" and a legacy handoff replace the whole filter state, so they END the lens
   *       ({@code endDoorFilterLens}); the door effect and {@code clearDoorLens} re-seed or reset it
   *       themselves.</li>
   * </ul>
   * Copies, never mutates, the sets: {@code before.types} can be the very Set React holds as state.
   *
   * @param {{types?: string[], dark?: boolean}} removed what the reader just took off
   */
  function forgetDoorFilters({ types = [], dark = false }) {
    const applied = appliedDoorLens.current;
    if (!applied.active) return;
    const beforeTypes = new Set(applied.before.types);
    const doorTypes = new Set(applied.doorTypes);
    types.forEach((t) => { beforeTypes.delete(t); doorTypes.delete(t); });
    const doorDark = dark ? false : applied.doorDark;
    appliedDoorLens.current = {
      active: true,
      before: { types: beforeTypes, dark: dark ? false : applied.before.dark },
      doorTypes,
      doorDark,
    };
  }
  /** Ends the door's filter lens outright: nothing of the snapshot is ever restored afterwards. */
  function endDoorFilterLens() {
    appliedDoorLens.current = {
      active: false, before: { types: new Set(), dark: false }, doorTypes: new Set(), doorDark: false,
    };
  }
  /** The dark-sky toggle every surface shares, reporting a switch-OFF to {@link forgetDoorFilters}. */
  function toggleDarkSky() {
    if (darkSkyFilter) forgetDoorFilters({ dark: true });
    filters.toggleDarkSky();
  }
  /**
   * The reader's subject filters and dark-sky toggle with the standing door's lens taken off, or
   * null when no door lens is standing. Subjects: what the reader had before the door, plus
   * anything they added since, minus the door's own. Dark sky: put back to what it was, if the door
   * is what switched it on. A plain function reading this render's state, like {@code clearDoorLens}.
   */
  function restoredDoorFilters() {
    const applied = appliedDoorLens.current;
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
   * Selecting a jump row (README §2: "Selecting a row fits the map to that region's bounds.
   * If the region lies outside 'My area', it switches scope to Whole catalogue automatically" —
   * "a jump is honest; a no-op is not"). `heat.areaSpots` is read directly for the "is this region
   * in scope" test rather than re-derived from `planningArea.areaRegions`: it already reflects
   * whichever scope is actually in force — the home planning area, or a single away region — so a
   * second computation could only ever disagree with the one the camera and the filters already
   * agree on.
   *
   * <p><b>The panel closes on selection — the bundle is silent on this, so the choice is stated
   * here rather than left to look accidental.</b> A jump is a COMPLETED navigation: the reader named
   * a destination and the camera has already moved there, so a panel left open afterward would sit
   * directly over the very ground they just asked to see. That is a different question from
   * `FiltersPopover`'s own rows, which rightly stay open on every press — a filter is a STANDING
   * choice the reader is still composing, one control at a time, and closing it on the first press
   * would make every subsequent one a fresh re-open (adversarial review + live browser finding,
   * map-tab-v2-plan.md §3 P11).
   */
  function jumpToRegion(regionName, readerPick = true) {
    const spots = heat?.spots || EMPTY_POINTS;
    const regionSpots = spots.filter((s) => s?.regionName === regionName);
    if (regionSpots.length === 0) return;
    const inArea = (heat?.areaSpots || EMPTY_POINTS).some((s) => s?.regionName === regionName);
    fitToSpots(regionSpots, regionName, inArea, readerPick);
  }

  /**
   * The frame half of a jump, shared by a region ({@link jumpToRegion}) and by an area picked in Find
   * ({@code findPick.kind === 'area'}, which passes {@code regionName: null}): fits the camera to the spots, widens the
   * scope to Everywhere when they lie outside the area in force, and records what it changed so the reset can undo it.
   *
   * @param {Array}   regionSpots the heat spots to frame (non-empty)
   * @param {?string} regionName  the region framed, or null for an area (the breadcrumb's region clause reads it)
   * @param {boolean} inArea      whether they already lie inside the scope in force
   * @param {boolean} [readerPick]  false for a door's jump, or one that comes with a newly selected place
   */
  function fitToSpots(regionSpots, regionName, inArea, readerPick = true) {
    // The scope this jump CHANGED, so `clearRegionJump` below can undo the whole of it. Carried
    // FORWARD across a second jump rather than re-derived there: the flip happens once, on the
    // first region outside the area, and `heatArea` is already false by the time the next row is
    // picked — so a fresh derivation would read "changed nothing" and strand the reader at
    // Everywhere after pressing a control whose only stated job is to undo a jump.
    let restoreArea = jumpFitOverride?.restoreArea ?? null;
    if (heatArea && !inArea) {
      setHeatArea(false);
      restoreArea = true;
    }
    setJumpFitOverride({
      bounds: latLngBounds(regionSpots, 0.06),
      nonce: nextJumpFitNonce(),
      restoreArea,
      // The reader's own region or area pick: the selected place is not panned back into view after it.
      readerPick,
      // The door breadcrumb's region clause (D2, plan-to-map-doors-plan.md §3 D2 task 3, §5
      // rule 3) reads THIS field to answer "is the carried region's jump still the scope in
      // force" — `jumpFitOverride` otherwise carries only bounds and a fit nonce, neither of
      // which names WHICH region is framed, so a stale carried-region clause could not tell a
      // fresh jump to a DIFFERENT region apart from the one a door actually landed on.
      regionName,
    });
    // Closes the jump menu — see this function's own doc for why a jump closes where a filter row
    // would not.
    setOpenMapMenu(null);
  }

  return {
    clearDoorLens, endDoorFilterLens, fitToSpots, handleMinStarsClick, jumpToRegion, resetToMyArea,
    restoredDoorFilters, toggleDarkSky, toggleShowStandDown, toggleShowUnrated, toggleTypeFilter,
  };
}