/**
 * The Filters count the reader sees, and the popover's "Clear all". Built below `MapView`'s early return, once the
 * door's lens is known: Clear all lifts a standing lens, and the count adds one for it.
 */
import { DEFAULT_MIN_STARS } from '../hooks/useMapFilters.js';

/**
 * @returns {{filterActiveCountWithDoor: number, clearAllMapFilters: function}}
 */
export function buildFilterSummary({
  minStars, activeTypeFilters, effectiveDriveTimeFilter, darkSkyFilter, doorLens, doorLensStanding,
  setActiveTypeFilters, resetMinStars, setDriveTimeFilter, setDarkSkyFilter, endDoorFilterLens, liftDoorLens,
  isNight,
}) {
  // ── Map tab chrome: FiltersPopover + the legend popover's counts (map-tab-v2-plan.md §3 P7) ──
  // The popover's chip shows a COUNT, never a text summary, and the count deliberately EXCLUDES scope — switching "My area" ⇄
  // "Everywhere" reframes the camera rather than hiding anything the reader asked to see
  // (README §4: "N = count of active filters, scope not counted").
  //
  // ⚠️ Admin stand-down/unknown toggles get the EXACT SAME treatment as scope — present, sticky,
  // uncounted — adjudicated on review: they are debug LENSES that widen the pool back out to
  // triaged/unrated locations a reader's own filters already excluded, not filters a reader chose
  // to narrow anything by. Counting them would make "Filters (1)" mean "an admin is looking at
  // triage data" as often as it means "this reader narrowed something", and Clear all resetting
  // them would fight the exact debugging session they exist for. D-8 ("ride along" in an
  // admin-only row) describes where they LIVE in the popover, not how the count or Clear all
  // treat them.
  const filterActiveCount = (minStars !== DEFAULT_MIN_STARS ? 1 : 0)
    + activeTypeFilters.size
    + (effectiveDriveTimeFilter > 0 ? 1 : 0)
    + (darkSkyFilter ? 1 : 0);

  /**
   * The popover's "Clear all" — every READER filter, but never scope and never the admin
   * stand-down/unknown lenses (both excluded for the reason `filterActiveCount` states above).
   */
  function clearAllMapFilters() {
    if (isNight) {
      clearNightFilters();
      return;
    }
    setActiveTypeFilters(new Set());
    resetMinStars();
    setDriveTimeFilter(0);
    setDarkSkyFilter(false);
    // "Clear all" leaves nothing of the reader's filters to hand back, and the door's own filter is
    // gone with them, so the door's filter lens ends here: a stale snapshot would otherwise be
    // unioned back in by the breadcrumb's `clear` or by the next door, resurrecting a filter the
    // reader explicitly cleared. The spot-set lens (`focusLensNames`) is the breadcrumb's, not a
    // reader filter, and stays.
    endDoorFilterLens();
    // A door's own narrowing (named spots, carried floor/reach/scope) is a filter the reader can see in the
    // badge, so "Clear all" lifts it too: a standing lens with nothing else set must not survive the button.
    if (doorLens) liftDoorLens();
  }
  /**
   * "Clear all" on a night: the subject choices are not in force here, so they are left as the reader has them for
   * Sun (`useMapSeasons`). A door's narrowing that is on show is lifted as always, which takes off only what the door
   * itself added.
   */
  function clearNightFilters() {
    resetMinStars();
    setDriveTimeFilter(0);
    if (doorLens) liftDoorLens();
    // After the lift, which puts the reader's own dark-sky toggle back.
    setDarkSkyFilter(false);
  }
  /** The Filters count as the reader sees it: their filters, plus one while a door's named spots or region still narrow. */
  const filterActiveCountWithDoor = filterActiveCount + (doorLens && doorLensStanding ? 1 : 0);

  return { filterActiveCountWithDoor, clearAllMapFilters };
}
