/**
 * `MapTopLeftChrome`'s props, all but its `toolbar` element, built from the Map's own state each render
 * (mapview-split-plan.md M24): the window control's row, the Best bet pill, the pull-down, the warning rows and lens,
 * and the Find rows.
 */
import { NO_TOPIC_CHIPS } from '../../utils/mapViewConstants.js';

/**
 * The pull-down under the window pill. Fell F5e: the window's light, "Tide this window" (the Pro tide line and the
 * big-seas line with its High-water times) and, on the phone, the origin. The hot-topic chips are on the map (Fell
 * F5j). The phone's is its own popover (`openMapMenu`'s 'pulldown', so the Escape ladder and exclusivity rules already
 * cover it); desktop's heads the window menu.
 */
function pulldownProps({
  isMobile, openMapMenu, setOpenMapMenu, headerLight, topicGrid, mapScreen, bigSeas, activeMapEvent, mapEvents,
  selectEvFromPulldown, pulldownHwTicks, selectHwFromPulldown,
}) {
  return {
    phone: isMobile,
    open: openMapMenu === 'pulldown',
    onOpenChange: (next) => setOpenMapMenu((cur) => {
      if (next) return 'pulldown';
      return cur === 'pulldown' ? null : cur;
    }),
    light: headerLight,
    tideDetail: topicGrid?.tideDetail ?? null,
    origin: isMobile ? (mapScreen?.originSlot ?? null) : null,
    bigSeas: {
      bigSeas,
      evRow: activeMapEvent,
      events: mapEvents,
      onSelectEv: selectEvFromPulldown,
      hwTicks: pulldownHwTicks,
      onSelectHw: selectHwFromPulldown,
    },
  };
}

/** The Met Office warning rows' inputs. */
function warningRowProps({
  activeMapEventId, activeMapEvent, locations, slotIndex, scoreIndex, openWarningId, selectedLoc, toggleWarning,
  pickOutWarning, warnFilter, warnHiddenById, toggleWarnLens,
}) {
  return {
    eventKey: activeMapEventId ?? 'none',
    event: activeMapEvent,
    locations,
    slotIndex,
    scoreIndex,
    openId: openWarningId,
    openPlaceId: selectedLoc?.id ?? undefined,
    onToggle: toggleWarning,
    onPickPlaces: pickOutWarning,
    lensWarningId: warnFilter?.warningId ?? null,
    hiddenById: warnHiddenById,
    onToggleLens: toggleWarnLens,
  };
}

/** The warning lens strip, or null while no lens stands. */
function lensStripProps({
  lensWarning, warnStripRef, warnFilter, warnApplies, warnHidden, mapWarningsApply, mapWarnings, mapServed,
  clearWarnLens,
}) {
  if (!lensWarning) return null;
  return {
    stripRef: warnStripRef,
    warning: lensWarning,
    regionId: warnFilter.regionId,
    applies: warnApplies,
    hidden: warnHidden,
    showFooter: !(mapWarningsApply && (mapWarnings.length > 0 || mapServed.stale)),
    onClear: clearWarnLens,
  };
}

/** Find's area row and note. */
function findRowProps({
  findAreaShown, setFocusLensNames, setFindAreaLens, findNoteShown, mapPaneRef, setFindNote,
}) {
  return {
    area: findAreaShown,
    onClearArea: () => { setFocusLensNames(null); setFindAreaLens(null); },
    note: findNoteShown,
    onDismissNote: () => {
      // The ✕ unmounts with the note: focus goes to the pane's own node, where its Escape rule still hears.
      mapPaneRef.current?.focus({ preventScroll: true });
      setFindNote(null);
    },
  };
}

/**
 * @param {object} args the Map's state; `olderDayNames` is what `olderDayLabels` returned
 * @returns {object} the props; the caller adds `toolbar`
 */
export function buildTopLeftChromeProps(args) {
  const {
    chromeTlRef, isMobile, skyChips, mapScreen, windowControlProps, canLoadOlder, olderDayNames, regionOnlyPick,
    bestBetShown, toggleBestBet,
  } = args;
  return {
    chromeTlRef,
    topicSky: isMobile ? NO_TOPIC_CHIPS : skyChips,
    windowSlot: mapScreen?.windowSlot,
    windowControl: windowControlProps,
    // The four older-day values (one object, shared with the peek sheet's Windows section in a later phase).
    olderDay: {
      canLoad: canLoadOlder,
      label: olderDayNames.olderDayLabel,
      emptyLabel: olderDayNames.emptyOlderDayLabel,
      loadingLabel: olderDayNames.olderDayLoadingLabel,
    },
    bestBet: { pick: regionOnlyPick, open: bestBetShown, onToggle: toggleBestBet },
    pulldown: pulldownProps(args),
    warnings: warningRowProps(args),
    lens: lensStripProps(args),
    find: findRowProps(args),
  };
}
