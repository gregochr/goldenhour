/** The toolbar's three controls' props, built from the Map's own state each render (mapview-split-plan.md M3). */
import { DARK_SKY_THRESHOLD } from './darkSky.js';
import { MAP_FILTER_CHIPS } from './mapViewConstants.js';

/**
 * `RegionsJump`'s own props, in ONE object rather than typed out twice — the desktop mount
 * (the toolbar, chip visible) and the phone mount (mounted once outside the peek body,
 * chip withheld, its `BottomSheet` opened from a Layers row instead — map-mobile-sheet-plan.md
 * §3 M2 task 6) are the SAME control at the SAME `openMapMenu` value; only the trigger differs.
 */
export function buildRegionsJumpProps({
  openMapMenu, setOpenMapMenu, jumpRows, jumpToRegion, applyAreaLens, findAreaShown, jumpFitOverride,
  jumpResetLabel, clearRegionJump, ratingWords, eventType,
}) {
  return {
    open: openMapMenu === 'jump',
    onOpenChange: (next) => setOpenMapMenu(next ? 'jump' : null),
    rows: jumpRows,
    words: ratingWords,
    eventType,
    onSelectRegion: jumpToRegion,
    // Your places (F4): `My places` and each bookmarked area frame their served member ids as a named-spot lens.
    onSelectFavourite: (entry) => {
      applyAreaLens(entry.name, entry.ids, entry.key);
      setOpenMapMenu(null);
    },
    activeFavourite: findAreaShown?.key ?? null,
    activeRegion: jumpFitOverride?.regionName ?? null,
    resetLabel: jumpResetLabel,
    onReset: clearRegionJump,
  };
}

/** The popover's reader filters: rating, subject, drive and dark sky. */
function filterChoiceProps({
  minStars, handleMinStarsClick, activeTypeFilters, toggleTypeFilter, seasonalFeatures, role, driveLocked,
  driveTier, driveTierMeasured, setDriveTimeFilter, darkSkyFilter, toggleDarkSky, ratingWords, eventType,
}) {
  return {
    minStars,
    words: ratingWords,
    eventType,
    onSelectMinStars: handleMinStarsClick,
    activeTypeFilters,
    onToggleType: toggleTypeFilter,
    subjectChips: MAP_FILTER_CHIPS,
    seasonalFeatures,
    role,
    // The shared tier, shown as Any when it cannot act: for a locked reader, and for one whose drives are
    // unmeasured (see `driveTierMeasured`), no tier filters anything, so none is shown pressed.
    driveTimeFilter: driveLocked || !driveTierMeasured ? 0 : (driveTier?.limitMinutes ?? 0),
    driveLocked,
    driveUnmeasured: !driveLocked && !driveTierMeasured,
    onSelectDriveTime: setDriveTimeFilter,
    darkSkyFilter,
    onToggleDarkSky: toggleDarkSky,
    darkSkyThreshold: DARK_SKY_THRESHOLD,
  };
}

/** The popover's scope segment, and the picks segment beside it. Camera only. */
function filterScopeProps({
  heat, heatArea, resetToMyArea, setJumpFitOverride, dropRegionJump, setPicksView, setHeatArea, bumpHeatFit,
  picksSegment, picksView,
}) {
  return {
    hasHome: Boolean(heat?.hasHome),
    heatArea,
    // `next === true` ("My area") is `resetToMyArea` itself — the SAME function `⌂` calls
    // (map-tab-v2-plan.md §3 P11's reconciliation) — so the two controls can never disagree about
    // what resetting scope means. `next === false` ("Everywhere") clears any standing jump
    // override for the identical reason: a stale region fit must not survive the reader's own
    // later choice to widen scope.
    onSelectScope: (next) => {
      if (next) { resetToMyArea(); return; }
      setJumpFitOverride(null);
      setPicksView(null);
      setHeatArea(false);
      bumpHeatFit();
    },
    areaLabel: heat?.areaLabel,
    // Sub-regions S5a-2: the shaped body's own scope segment, with at least one pick; camera only.
    picksScope: picksSegment ? {
      view: picksView,
      onSelect: (next) => {
        // The segment frames the picks, but the row beside it still says which scope is in force.
        dropRegionJump();
        setPicksView(next);
        bumpHeatFit();
      },
    } : null,
  };
}

/** The popover's admin rows, badge, narrowing line, counts and Clear all. */
function filterFooterProps({
  isAuroraMode, isAstroMode, role, showStandDown, toggleShowStandDown, hasStandDown, showUnrated,
  toggleShowUnrated, hasUnrated, filterActiveCountWithDoor, isMobile, doorLens, scopedOwnCount, scopeOwnCount,
  clearAllMapFilters,
}) {
  return {
    isAuroraMode,
    isAstroMode,
    showAdminRow: role === 'ADMIN' && !isAuroraMode && !isAstroMode,
    showStandDown,
    onToggleStandDown: toggleShowStandDown,
    hasStandDown,
    showUnrated,
    onToggleUnrated: toggleShowUnrated,
    hasUnrated,
    // The badge: the reader's active filters, plus one while a door's named spots or region still narrow the map.
    activeCount: filterActiveCountWithDoor,
    // The phone states the narrowing in its own line above the map (`MapLensLine`), so its sheet carries no row.
    doorLens: isMobile ? null : doorLens,
    filteredCount: scopedOwnCount,
    scopeCount: scopeOwnCount,
    onClearAll: clearAllMapFilters,
  };
}

/** `FiltersPopover`'s own props — the identical one-object-not-two-mounts shape as
 * {@link buildRegionsJumpProps}, above. */
export function buildFiltersPopoverProps(args) {
  const { openMapMenu, setOpenMapMenu } = args;
  return {
    open: openMapMenu === 'filters',
    onOpenChange: (next) => setOpenMapMenu(next ? 'filters' : null),
    ...filterChoiceProps(args),
    ...filterScopeProps(args),
    ...filterFooterProps(args),
  };
}

/**
 * The window control, controlled for menu exclusivity (map-tab-v2-plan.md §3 P7). `openMapMenu`
 * is this pane's own "which popover is open" — shared with `FiltersPopover` above so a press on
 * either closes the other, and with the map-background click controller inside `MapContainer`.
 */
export function buildWindowControlProps({
  shaped, auroraAlertNight, auroraAlertLevel, mapEvents, activeEvIndex, selectEvRow, openMapMenu, setOpenMapMenu,
  evVerdicts, heatArea, heat, activeMapEvent, openDrilldown, winPillRef, stepControlRef, startOlderLoad,
  ratedCounts, mapTodayStr, thinCounts, betterNext, isMobile, auroraDoor, handlePeekPress, sheetSection,
}) {
  return {
    shaped,
    auroraAlertNight,
    auroraAlertLevel,
    events: mapEvents,
    activeIndex: activeEvIndex,
    onSelect: selectEvRow,
    open: openMapMenu === 'window',
    // ⚠️ **Closing the MENU must not close the drilldown**, and until L6 it did. `WindowControl`
    // calls `setOpen(false)` from four places — Escape, an outside press, picking a row, and the
    // ‹ › STEPPERS — and each landed here as an unconditional `setOpenMapMenu(null)`, so an 11px
    // stepper beside the pill silently discarded both levels of a panel that is not its dropdown.
    // The design's rule is explicit ("Panels ... close on their own chip, their close button, or
    // Escape"), and a stepper is none of the three. A functional update so a close only clears
    // the value the control actually owns; opening still replaces whatever was up, which is the
    // exclusivity rule P7 asks for. Found by an adversarial review, which also caught the
    // `panelRegion` doc claiming the opposite of what shipped.
    onOpenChange: (next) => setOpenMapMenu((cur) => {
      if (next) return 'window';
      return cur === 'window' ? null : cur;
    }),
    verdicts: evVerdicts,
    // Only the all-in-scope wording turns on this: "everywhere in your area" versus "everywhere".
    // `heatArea` IS the scope segment, so the words and the tally can never describe two
    // different pools.
    //
    // ⚠️ `heat.hasHome` is the second term, and without it the phrase lies to the reader it most
    // affects. `heatArea` initialises to `true` and the scope SEGMENT is withheld entirely when
    // there is no home to scope from (`FiltersPopover`'s own rule, and `WindowFirstMapPane` sets
    // `hasHome` false precisely when the area IS the whole catalogue) — so a reader with no
    // postcode saw "everywhere in your area" over every region there is, with no control on
    // screen that could have said otherwise. With no area, the honest word is "everywhere".
    scopeIsArea: heatArea && Boolean(heat?.hasHome),
    // The drilldown's entry (map-landing-plan.md §3 L5). Withheld when the map is on a date the
    // EV list has no row for at all — there would be no window for the panel to be about.
    // ⚠️ `served`, not merely "there is a row". A D-13 filler is a window the briefing served
    // nothing for, so the drilldown has nothing to open onto: `buildPanelRegionRows` reads the
    // index directly and would still print each region's served verdict beside `0 of N at 4★+`,
    // which is the same false claim the pill's own `served` gate removes one line up. Withholding
    // the entry is the honest form — there is no answer to drill into.
    onOpenWindowPanel: activeMapEvent && activeMapEvent.served !== false ? openDrilldown : null,
    pillRef: winPillRef,
    registerStep: (step) => { stepControlRef.current = step; },
    // The older-day fetch (outcome-rating-plan.md §2 #2, O3b): `‹` on the oldest window and the
    // Load row fetch the next older stored day; the pill says so while it is out.
    onLoadOlderDay: startOlderLoad,
    ratedCounts,
    // The map's one clock, so the menu's day headings agree with the rows' labels.
    todayStr: mapTodayStr,
    thinCounts,
    betterNext,
    // Desktop only: the phone's menu never opens (`pillOverride`), its door is in the peek sheet.
    auroraDoor: isMobile ? null : auroraDoor,
    // Phone only (map-mobile-sheet-plan.md §3 M2 task 4) — the pill body toggles the peek
    // sheet's Windows section instead of this control's own dropdown, which stays permanently
    // closed there (`open` is `openMapMenu === 'window'`, a value the phone never sets). See
    // `WindowControl`'s own doc on the prop for why the popup semantics travel with it.
    pillOverride: isMobile ? {
      onPress: () => handlePeekPress('win'),
      expanded: sheetSection === 'win',
      controlsId: 'wf-map-peek-body',
    } : null,
  };
}
