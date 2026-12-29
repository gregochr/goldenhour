import { useEffect, useRef, useState } from 'react';
import { findPickLocation, findPickRelaxation } from '../utils/mapDoorPlans.js';
import { EMPTY_POINTS } from '../utils/mapViewModel.js';
import { heatSpotKey } from '../utils/heatSpots.js';

/**
 * `MapView`'s side of Find (find-and-favourites-plan.md F1, F2 and F4): the pick effect, the named-spot lens an area or
 * the Regions list's Your places applies, and the note saying what a pick relaxed. Moved out of `MapView` unchanged.
 *
 * <p>Find opening closes the map's menus through `setOpenMapMenu`, `MapView`'s own state, adjusted during render: both
 * belong to one component, so there is no commit in which a menu and Find both stand.
 *
 * @param {object} args Find's two props, what a pick reads, and what it writes. The functions are this render's own.
 * @returns {{applyAreaLens: function, findNoteShown: ?object, findAreaShown: ?object, setFindNote: function,
 *   setFindAreaLens: function}}
 */
export function useMapFind({
  findPick, findOpen, paneVisible, locations, heat, heatArea, selectedLocationName, setSelectedLocationName,
  focusLensNames, setFocusLensNames, setOpenMapMenu, setTopicAnnounce, filters, minStars, activeTypeFilters,
  setActiveTypeFilters, darkSkyFilter, effectiveDriveTimeFilter, driveMinutesFor, setDriveRelaxedFor,
  getRatingForLocation, isRuledOutLocation, jumpToRegion, fitToSpots, setFlyTarget, clearDoorLens, toggleDarkSky, arrivalOpenNameRef,
  ratingWords,
}) {
  /**
   * What the last Find pick relaxed so its place could be seen — `{name, text}`, or null. Shown only while that
   * place is still the selection ({@code findNoteShown}), so it can never describe a map the reader has left.
   */
  const [findNote, setFindNote] = useState(null);
  /**
   * The area a Find pick put the map on, as `{name, names}`, or null. The lens itself is `focusLensNames`; this only
   * remembers whose it is. The chip shows while that very set is still the lens in force, so a door that replaced it
   * (or a clear) can never leave the chip naming an area the map is no longer showing.
   */
  const [findAreaLens, setFindAreaLens] = useState(null);
  /** The last Find pick this map applied. Seeded with whatever is in flight at mount, which is spent: see below. */
  const appliedFindNonce = useRef(findPick?.nonce ?? null);
  // Find is a modal over the pane, and the menus (Filters, Regions, the phone's peek sections) are not dialogs, so
  // opening it does not take them down: one left open would sit under the callout the pick is about to open.
  // Adjusted during render on the rising edge (React's "derive state from a changed prop" shape), so no effect
  // and no commit in which both a menu and Find stand.
  const [findWasOpen, setFindWasOpen] = useState(findOpen);
  if (findOpen !== findWasOpen) {
    setFindWasOpen(findOpen);
    if (findOpen) setOpenMapMenu(null);
  }
  /**
   * Puts the map on a named set of places: fits the camera to them and applies the named-spot lens
   * ({@code focusLensNames}) with its visible {@code Showing X · clear} chip. Shared by an area picked in Find, a
   * bookmarked area picked in the Regions list and that list's {@code My places} (find-and-favourites-plan.md F4); the
   * ids are the SERVED ones (an area's {@code locationIds}, or the favourites' merged {@code locationIds}), resolved
   * to names against this roster. Never a cluster or an area marker, and it changes no rating.
   *
   * @param {string} name what the chip and the announcement call the set
   * @param {number[]} locationIds the member location ids
   * @param {?string} key the picker entry's key, so the list can mark the frame in force; null from Find
   */
  function applyAreaLens(name, locationIds, key) {
    const ids = new Set(locationIds ?? []);
    const members = locations.filter((l) => ids.has(l.id) && l.enabled !== false);
    const names = new Set(members.map((l) => l.name));
    if (names.size === 0) return;
    const spots = (heat?.spots || EMPTY_POINTS).filter((sp) => names.has(sp?.name));
    if (spots.length > 0) {
      const areaKeys = new Set((heat?.areaSpots || EMPTY_POINTS).map(heatSpotKey));
      fitToSpots(spots, null, spots.every((sp) => areaKeys.has(heatSpotKey(sp))));
    } else {
      const anchor = members.find((l) => Number.isFinite(l.lat) && Number.isFinite(l.lon));
      if (anchor) setFlyTarget({ lat: anchor.lat, lon: anchor.lon });
    }
    // A standing plan-door lens (its named set, subject filter and dark sky) ends here: one named-spot lens is in
    // force at a time, and the lens's `clear` must leave no door state behind.
    clearDoorLens();
    setFocusLensNames(names);
    setFindAreaLens({ name, names, key });
    // A selection outside the lens is cleared, as a door's lens does: the callout would otherwise describe a place
    // the chip says is not shown.
    setSelectedLocationName((prev) => (prev != null && names.has(prev) ? prev : null));
    setFindNote(null);
    setTopicAnnounce(`Showing ${name}: ${names.size} ${names.size === 1 ? 'spot' : 'spots'}.`);
  }

  /**
   * A place or region picked in Find (find-and-favourites-plan.md F1). Its own channel and its own effect, like
   * `MapView`'s {@code askWindow} effect and for the same reason: {@code planHandoff} is a DOOR, which carries a window and
   * the Plan's lens, and a Find pick carries neither.
   *
   * <p><b>A region</b> is the Regions picker's own jump ({@code jumpToRegion}): a pan and a frame, switching the
   * scope to Everywhere only when the region is outside the area, exactly as the picker does. It never calls
   * {@code setOrigin} — an origin move reaches the rings and every drive time — and nothing here can.
   *
   * <p><b>A place</b> is selected (its callout is the destination) and the camera goes to it, with the reader's
   * window left exactly as it was. The filters that would HIDE the place are relaxed in memory, and only those
   * (star floor, drive tier, subject chips, dark sky, the My area scope), and the reader is told which: the
   * saved star floor is never written, so a reload brings their own back. A place with no rating for the window is
   * not hidden by the floor at all — the selected place is always drawn, with the callout's own "Not scored yet".
   *
   * <p>Applied ONCE per nonce, and only while the pane is on screen ({@code paneVisible}, the camera's own gate):
   * Find's modal is still in the DOM the render the pick arrives in, so the effect re-runs the moment it is gone.
   */
  useEffect(() => {
    if (!findPick || !paneVisible || appliedFindNonce.current === findPick.nonce) return;
    appliedFindNonce.current = findPick.nonce;
    void (async () => {
      if (findPick.kind === 'region') {
        jumpToRegion(findPick.name);
        return;
      }
      if (findPick.kind === 'area') {
        applyAreaLens(findPick.name, findPick.ids, null);
        return;
      }
      const loc = findPickLocation(findPick, locations);
      if (!loc) return;
      const plan = findPickRelaxation(loc, {
        rating: getRatingForLocation(loc), ruledOut: isRuledOutLocation(loc), minStars, words: ratingWords, activeTypeFilters, darkSkyFilter, effectiveDriveTimeFilter,
        driveMinutesFor, heatArea, heat,
      });
      // In memory only: `setMinStarsInMemory` never writes `mapFilterMinStars`, so the reader's saved floor survives a reload.
      if (plan.floorTo != null) filters.setMinStarsInMemory(plan.floorTo);
      if (plan.typesToAdd.length > 0) setActiveTypeFilters(new Set([...activeTypeFilters, ...plan.typesToAdd]));
      if (plan.toggleDark) toggleDarkSky();
      if (plan.driveRelaxed) setDriveRelaxedFor(loc.name);
      // Outside the area the map is framed to: frame its region (which widens the scope, as the picker does)
      // rather than flying to a pin the area frame would then refit away from.
      if (plan.outsideArea) jumpToRegion(loc.regionName, false);
      else setFlyTarget({ lat: loc.lat, lon: loc.lon });
      const { relaxed } = plan;
      // The reader chose this place, even if the arrival had opened it already: Escape closes it before the view.
      arrivalOpenNameRef.current = null;
      setSelectedLocationName(loc.name);
      if (relaxed.length > 0) {
        const text = `Showing ${loc.name}: ${relaxed.join(', ')} relaxed for it.`;
        setFindNote({ name: loc.name, text });
        setTopicAnnounce(text);
      } else {
        setFindNote(null);
      }
    })();
    // The nonce IS the trigger and the pane being on screen the other; everything else is read when it fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findPick?.nonce, paneVisible]);
  const findNoteShown = findNote != null && selectedLocationName === findNote.name ? findNote : null;
  const findAreaShown = findAreaLens != null && focusLensNames === findAreaLens.names ? findAreaLens : null;

  return {
    applyAreaLens, findNoteShown, findAreaShown, setFindNote, setFindAreaLens,
  };
}
