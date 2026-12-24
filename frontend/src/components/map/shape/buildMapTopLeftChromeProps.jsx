import { NO_TOPIC_CHIPS } from '../../../utils/mapViewConstants.js';
import MapToolbar from '../MapToolbar.jsx';
import { listUnavailableReason } from '../../../utils/mapListReason.js';

function chromeTlRefOf({ chromeTlRef }) {
  return chromeTlRef;
}

function topicSkyOf({ isMobile, marksOut }) {
  const { skyChips } = marksOut;
  return isMobile ? NO_TOPIC_CHIPS : skyChips;
}

function toolbarOf({
  askRefsOut, eventsOut, filtersPopoverProps, isMobile, mapListOut, marksOut, props, regionsJumpProps,
  rowPickOut, selectedWindowOut, tideStripModel, tideStripSunriseTime, tideStripSunsetTime, upsellOut,
}) {
  const { activeMapEvent } = eventsOut;
  const {
    closeTideStrip, closeTideUpsell, closeTideUpsellForGoneTeaser, closeTideUpsellQuietly, openTideUpsell,
    tideStripOpen, tideUpsellOpen, toggleTideStrip,
  } = upsellOut;
  const { onOpenList, tideLocked } = props;
  const { pressMapList } = mapListOut;
  const { selectEvRow } = rowPickOut;
  const { selectedCard } = selectedWindowOut;
  const { tideUpsellId, tideUpsellOpenerRef, tideUpsellRootRef } = askRefsOut;
  const { topicChipProps } = marksOut;
  return isMobile ? null : (
            <MapToolbar
              topics={topicChipProps}
              regionsJumpProps={regionsJumpProps}
              filtersPopoverProps={filtersPopoverProps}
              list={{
                offered: Boolean(onOpenList),
                reason: onOpenList ? listUnavailableReason(activeMapEvent, selectedCard) : null,
                onPress: pressMapList,
              }}
              tide={{
                model: tideStripModel,
                tide: activeMapEvent?.tide ?? null,
                locked: tideLocked,
                open: tideStripOpen,
                onToggle: toggleTideStrip,
                onClose: closeTideStrip,
                activeRow: activeMapEvent,
                sunriseTime: tideStripSunriseTime,
                sunsetTime: tideStripSunsetTime,
                onSelectEv: selectEvRow,
                upsell: {
                  open: tideUpsellOpen,
                  id: tideUpsellId,
                  rootRef: tideUpsellRootRef,
                  openerRef: tideUpsellOpenerRef,
                  onOpen: openTideUpsell,
                  onTeaserGone: closeTideUpsellForGoneTeaser,
                  onClose: closeTideUpsell,
                  onFocusAway: closeTideUpsellQuietly,
                },
              }}
            />
          );
}

function windowSlotOf({ mapScreen }) {
  return mapScreen?.windowSlot;
}

function windowControlOf({ windowControlProps }) {
  return windowControlProps;
}

function olderDayOf({ olderDay }) {
  return olderDay;
}

function bestBetOf({ closersOut, selectedWindowOut }) {
  const { bestBetShown, regionOnlyPick } = selectedWindowOut;
  const { toggleBestBet } = closersOut;
  return { pick: regionOnlyPick, open: bestBetShown, onToggle: toggleBestBet };
}

function pulldownOf({
  eventsOut, isMobile, mapHeaderOut, mapScreen, marksOut, menusOut, props, topicDataOut,
}) {
  const { activeMapEvent, mapEvents } = eventsOut;
  const { bigSeas } = props;
  const { headerLight } = mapHeaderOut;
  const { openMapMenu, setOpenMapMenu } = menusOut;
  const { pulldownHwTicks, topicGrid } = topicDataOut;
  const { selectEvFromPulldown, selectHwFromPulldown } = marksOut;
  return {
            // Fell F5e: the window's light, "Tide this window" (the Pro tide line and the big-seas line with its
            // High-water times) and, on the phone, the origin. The hot-topic chips are on the map (Fell F5j). The phone's is its own popover (`openMapMenu`'s
            // 'pulldown', so the Escape ladder and exclusivity rules already cover it); desktop's heads the window menu.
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

function warningsOf({ eventsOut, lensOut, menusOut, props, ratingsOut, warningsOut }) {
  const { activeMapEvent, activeMapEventId } = eventsOut;
  const { locations, scoreIndex, slotIndex } = props;
  const { openWarningId, toggleWarning, warnFilter } = menusOut;
  const { pickOutWarning, toggleWarnLens } = lensOut;
  const { selectedLoc } = ratingsOut;
  const { warnHiddenById } = warningsOut;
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

function lensOf({ lensOut, menusOut, warningsOut }) {
  const { clearWarnLens } = lensOut;
  const { lensWarning, mapServed, mapWarnings, mapWarningsApply, warnApplies, warnHidden } = warningsOut;
  const { warnFilter, warnStripRef } = menusOut;
  return lensWarning ? {
            stripRef: warnStripRef,
            warning: lensWarning,
            regionId: warnFilter.regionId,
            applies: warnApplies,
            hidden: warnHidden,
            showFooter: !(mapWarningsApply && (mapWarnings.length > 0 || mapServed.stale)),
            onClear: clearWarnLens,
          } : null;
}

function findOf({ findOut, mapPaneRef, reachOut }) {
  const { findAreaShown, findNoteShown, setFindAreaLens, setFindNote } = findOut;
  const { setFocusLensNames } = reachOut;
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

/** Prototype: MapTopLeftChrome's props. */
export function buildMapTopLeftChromeProps(shown) {
  return {
    chromeTlRef: chromeTlRefOf(shown),
    topicSky: topicSkyOf(shown),
    toolbar: toolbarOf(shown),
    windowSlot: windowSlotOf(shown),
    windowControl: windowControlOf(shown),
    olderDay: olderDayOf(shown),
    bestBet: bestBetOf(shown),
    pulldown: pulldownOf(shown),
    warnings: warningsOf(shown),
    lens: lensOf(shown),
    find: findOf(shown),
  };
}
