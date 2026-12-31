/** `MapToolbar`'s props, the desktop's and tablet's first row, built from the Map's own state each render (M24). */
import { listUnavailableReason } from '../../utils/mapListReason.js';

/** The Tide button, the strip under it and the Lite upsell. */
function tideButtonProps({
  tideStrip, activeMapEvent, tideLocked, tideUpsell, tideUpsellAnchors, selectEvRow,
}) {
  return {
    model: tideStrip.tideStripModel,
    tide: activeMapEvent?.tide ?? null,
    locked: tideLocked,
    open: tideUpsell.tideStripOpen,
    onToggle: tideUpsell.toggleTideStrip,
    onClose: tideUpsell.closeTideStrip,
    activeRow: activeMapEvent,
    sunriseTime: tideStrip.tideStripSunriseTime,
    sunsetTime: tideStrip.tideStripSunsetTime,
    onSelectEv: selectEvRow,
    upsell: {
      open: tideUpsell.tideUpsellOpen,
      id: tideUpsellAnchors.tideUpsellId,
      rootRef: tideUpsellAnchors.tideUpsellRootRef,
      openerRef: tideUpsellAnchors.tideUpsellOpenerRef,
      onOpen: tideUpsell.openTideUpsell,
      onTeaserGone: tideUpsell.closeTideUpsellForGoneTeaser,
      onClose: tideUpsell.closeTideUpsell,
      onFocusAway: tideUpsell.closeTideUpsellQuietly,
    },
  };
}

/**
 * @param {object} args the chip and popover props already built for the toolbar, the List door's facts, and the Tide
 *        button's inputs (`tideStrip` from `buildTideStripView`, `tideUpsell` and `tideUpsellAnchors` from their hooks)
 * @returns {object} the props
 */
export function buildMapToolbarProps(args) {
  const {
    topicChipProps, regionsJumpProps, filtersPopoverProps, onOpenList, activeMapEvent, selectedCard, pressMapList,
    ratingRetrying,
  } = args;
  return {
    topics: topicChipProps,
    regionsJumpProps,
    filtersPopoverProps,
    list: {
      offered: Boolean(onOpenList),
      reason: onOpenList ? listUnavailableReason(activeMapEvent, selectedCard, ratingRetrying) : null,
      onPress: pressMapList,
    },
    tide: tideButtonProps(args),
  };
}
