import { NO_TOPIC_TYPES } from '../../utils/mapViewConstants.js';
import { useMemo } from 'react';
import { markOnlySpotsFor, markedSpotsFor, marksOf, topicMarksFor } from '../../utils/mapViewModel.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useTopicMarks({
  askRefsOut, dialogsOut, doorStateOut, eventsOut, fieldOut, highWaterOut, isMobile, mapPaneRef, menusOut,
  pendingTopicAnnounce, props, ratingsOut, rowPickOut, spotsOut, tideCuesOut, topicDataOut, topicsOut,
  upsellOut, warningsOut,
}) {
  const { activeMapEvent } = eventsOut;
  const { heatOffered } = fieldOut;
  const { labelSpots, spotOf } = spotsOut;
  const { locations } = props;
  const { locationsById, topicChips } = topicDataOut;
  const { lockedTopicTypes, openTideUpsell, tideUpsellOpen } = upsellOut;
  const { openMapMenu, setOpenMapMenu } = menusOut;
  const { selectEvRow } = rowPickOut;
  const { selectedLoc } = ratingsOut;
  const { spendTopicDoor } = doorStateOut;
  const { symbolsAvailable } = highWaterOut;
  const { tidePeekShown } = tideCuesOut;
  const { tideUpsellId } = askRefsOut;
  const { topicSel } = topicsOut;
  const { warnCovered } = warningsOut;
  const { winPillRef } = dialogsOut;
  // Symbols can only be drawn on a Heat map; a whole-sky or place-less topic marks no place. The marks are the UNION
  // over the selected types, in selection order (a shared place shows its badges in that order).
  const selectedTopicTypes = topicSel.types;
  const markedTopicTypes = symbolsAvailable ? selectedTopicTypes : NO_TOPIC_TYPES;
  const topicMarks = useMemo(() => topicMarksFor(topicChips, markedTopicTypes, locations), [topicChips, markedTopicTypes, locations]);
  const topicMarksDrawn = topicMarks.size > 0;
  // The selected place's topics, for the callout's topic line (empty when none).
  const selectedPlaceMarks = marksOf(topicMarks, locationsById, selectedLoc);
  // ── The marked places' names (topic-ring-names-plan.md, map-topics-back-plan.md T2) ───────────────────────────
  // What `MapLabels` draws from while a hot topic's symbols are up: `labelSpots` with each marked place carrying
  // `topicMarks` (offered first by `chipCandidates`, exempt from `omitUnrated`, not dimmed), plus a spot APPENDED
  // for each marked place the reader's filters dropped (stand-down, star floor, subject chips, drive filter ...),
  // because the symbol is drawn past those filters and a symbol with no name does not say where to go. Appended
  // spots carry `topicMarkAdded` so the region labels ignore them. Identity is id first, name second, and a place is
  // "already there" if EITHER its id or its name is (every downstream key is the name). The catalogue row feeds
  // `spotOf` (a heat roster entry lacks `lon` and `tideType`); no row or no finite coordinates, no spot. Nothing
  // else reads this list: the tide strip, counts, Ask and the big-seas suppression keep `labelSpots`. Big seas'
  // structures are marked where they already are but never appended: the big-seas chips name them. With nothing
  // marked this IS `labelSpots` (same reference, so nothing downstream re-runs).
  const markedChipSpots = useMemo(
    () => markedSpotsFor({
      labelSpots, marks: topicMarks, locationsById, locations, spotOf,
    }),
    [topicMarks, labelSpots, locationsById, locations, spotOf],
  );
  // The Big-seas-only marked places no label spot names: drawn as badges alone, never as chips.
  const markOnlySpots = useMemo(
    () => markOnlySpotsFor({
      labelSpots, marks: topicMarks, locationsById, locations, spotOf,
    }),
    [topicMarks, labelSpots, locationsById, locations, spotOf],
  );
  // The places inside a picked-out warning carry `warnIn`, so `chipCandidates` offers every one in view outside the
  // label budget (as it offers a marked place), instead of spending the budget on faded places (section 16.6).
  const chipSpots = useMemo(() => (warnCovered
    ? markedChipSpots.map((spot) => (warnCovered.has(spot.name) ? { ...spot, warnIn: true } : spot))
    : markedChipSpots), [markedChipSpots, warnCovered]);
  /** Toggles a chip: a press flips that one topic and never touches the others. The outcome goes to the status region. */
  function toggleTopic(type, opener = null) {
    // A LITE tide type never joins the selection: its door opens the upsell instead.
    if (lockedTopicTypes.includes(type)) {
      openTideUpsell(opener);
      return;
    }
    spendTopicDoor();
    topicSel.toggle(type);
  }
  // The chips' props, one set for both homes: the desktop and tablet toolbar's row and the phone's column.
  const topicChipProps = {
    chips: topicChips,
    selectedTypes: selectedTopicTypes,
    onToggle: toggleTopic,
    lockedTopicTypes,
    upsellOpen: isMobile ? openMapMenu === 'peek:tide' : tideUpsellOpen,
    upsellId: tideUpsellOpen ? tideUpsellId : undefined,
    doorPopup: !isMobile,
    doorDisabled: isMobile && !tidePeekShown,
    fallbackFocus: () => mapPaneRef.current?.focus({ preventScroll: true }),
  };
  // The whole-sky topics that are on, in the order they were switched on: they mark no place, so each prints one line.
  const skyChips = useMemo(
    () => selectedTopicTypes.map((type) => topicChips.find((chip) => chip.type === type)).filter((chip) => chip?.wholeSky),
    [selectedTopicTypes, topicChips],
  );
  // The phone's column shows while the window has any topic; it is the chips' only home there.
  const topicColumnShown = isMobile && topicChips.length > 0;
  // The chips sit outside both observed chrome groups (the phone column) or widen the toolbar without changing the group's
  // height (the desktop row), so how many there are joins the label layers' repaint key.
  const topicChipsKey = topicChips.length;
  /** The big-seas line's jump from inside the pull-down: the same move, the pull-down closes, focus to the pill. */
  function selectEvFromPulldown(row) {
    winPillRef.current?.focus({ preventScroll: true });
    setOpenMapMenu(null);
    selectEvRow(row);
  }
  /**
   * A press on a High-water time in the pull-down's big-seas chip (Fell F5e; moved here from the topic strip's tick):
   * move to that daylight High-water row through the same {@code selectEvRow} the window control uses (so a FUTURE
   * row hands its date to {@code onSelectDate} and the parent and the pane stay in step). The pull-down has parked
   * focus on its own opener already. Arriving on the row auto-selects Big seas (the effect above), and the sentence
   * the press built ("Window moved to Fri high water 12:40") is spoken after the row-change clear. The pull-down
   * closes with the move.
   */
  function selectHwFromPulldown(row, movedMessage = null) {
    // Focus goes to the window pill first (the pull-down is about to unmount with the press inside it), the order
    // the menu's own rows use.
    winPillRef.current?.focus({ preventScroll: true });
    setOpenMapMenu(null);
    if (!row || row.id === activeMapEvent?.id) return;
    pendingTopicAnnounce.current = movedMessage;
    selectEvRow(row);
  }
  // Whether a desktop Legend panel is mounted at all: whenever heat is offered.
  const legendMounted = heatOffered && !isMobile;

  return {
    chipSpots, legendMounted, markOnlySpots, selectEvFromPulldown, selectHwFromPulldown, selectedPlaceMarks,
    selectedTopicTypes, skyChips, topicChipProps, topicChipsKey, topicColumnShown, topicMarksDrawn,
  };
}