import { useEffect, useMemo } from 'react';
import { useTopicSelection } from './useTopicSelection.js';
import {
  markedSpotsFor, markOnlySpotsFor, marksOf, topicMarksFor,
} from '../utils/mapViewModel.js';
import { topicDoorStep } from '../utils/mapDoorPlans.js';
import { NO_HOT_TOPICS, NO_TOPIC_TYPES } from '../utils/mapViewConstants.js';

/**
 * The map's hot topics, moved out of {@code MapView} (mapview-split-plan.md, M18): the selection with the doors onto it,
 * then what a selection draws. The selection's own rules are `hooks/useTopicSelection.js`'s.
 */

/**
 * The selection, the Plan-to-map door's topic and the reader's chip press.
 *
 * @param {object} args the window's chips and row id, whether it is the High-water row, the rows and served topics,
 *        the locked types, the status writer, the plan handoff with the nonce ref of the door already spent and the
 *        writer that spends it, the window on screen, and the Tide upsell opener
 * @returns {{topicSel: object, toggleTopic: Function}} {@code useTopicSelection}'s answer and the chip press
 */
export function useMapTopics({
  topicChips, topicRowId, onHighWaterRow, mapEvents, hotTopics, topicRoster, lockedTopicTypes, announceTopic,
  planHandoff, appliedTopicNonceRef, spendTopicDoor, eventType, activeMapEvent, openTideUpsell,
}) {
  const topicSel = useTopicSelection({
    chips: topicChips,
    rowId: topicRowId,
    onHighWaterRow,
    dataReady: mapEvents.length > 0 && Array.isArray(hotTopics) && hotTopics !== NO_HOT_TOPICS && topicRoster.length > 0,
    lockedTypes: lockedTopicTypes,
    announce: announceTopic,
  });
  /**
   * The Plan-to-map door's topic: the selection becomes exactly that one topic, replacing any earlier one (the map
   * opens on what the reader came to see). The door only fires when the landed window carries the chip.
   */
  function pickTopicFromDoor(type) {
    // Defence in depth: the door's effect has already refused a locked type.
    if (lockedTopicTypes.includes(type)) return;
    spendTopicDoor();
    topicSel.door(type);
  }
  // ── A door that names a topic (T3, `coming-up-glance-plan.md`): a Coming up weather chip opens the Map at its
  // window with that topic's chip selected. The door gets ONE chance, keyed on the handoff nonce; the nonce is
  // spent (`appliedTopicNonceRef`) by whichever comes first:
  //   (a) the selection is applied (through `pickTopicFromDoor`, which REPLACES the set with that one type, only when the
  //       landed window carries it);
  //   (b) the reader changes the window (`selectEvRow` - the pill, the steppers, the strip's moves - or
  //       `followWindowRow`; the aurora auto-jump does not spend, (d) covers wherever it lands);
  //   (c) the reader makes any topic choice (`toggleTopic`, `pickTopicFromDoor`, either Escape path clearing it);
  //   (d) the effect evaluates once the door's event is the map's event and rows exist, and the active window is
  //       NOT the door's date and event (the map landed elsewhere, or the door's row is absent): spent, no selection;
  //   (e) the door's window has landed and the topic data is loaded: DECIDED at once - applied if the chip is
  //       there, otherwise spent with no selection, so a later poll or scope change that adds the chip is ignored.
  // The door WAITS only for data that is not there yet: rows not loaded, or `hotTopics` not served (a null or
  // absent list). A re-render of the same nonce never re-selects, so a reader's deselect stays.
  useEffect(() => {
    const step = topicDoorStep({
      planHandoff, appliedNonce: appliedTopicNonceRef.current, eventType, activeMapEvent,
      mapEventCount: mapEvents.length, hotTopics, noHotTopics: NO_HOT_TOPICS, topicRosterCount: topicRoster.length,
    });
    if (step === 'skip') return;
    appliedTopicNonceRef.current = planHandoff.nonce;
    // A LITE reader's tide door lands the Map with NO topic selected and opens nothing (the nonce is spent).
    if (step !== 'decide') return;
    // A door names a topic type; a family chip answers for each of its members (SNOW_TOPS presses Snow).
    const chip = topicChips.find((c) => (c.members ?? [c.type]).includes(planHandoff.topicType));
    if (chip && !lockedTopicTypes.includes(chip.type)) pickTopicFromDoor(chip.type);
    // `pickTopicFromDoor` is re-made each render; the nonce, the landed row and the chips are the triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planHandoff?.nonce, activeMapEvent, topicChips, eventType, hotTopics, topicRoster]);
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
  return { topicSel, toggleTopic };
}

/**
 * What the selected topics draw: the marks, the label layers' spot lists and the chips' props.
 *
 * @param {object} args the selection and the chip press from {@link useMapTopics}, whether heat is offered, the
 *        window's chips, the catalogue, the selected place, the label spots, the places a picked-out warning covers,
 *        and the chips' surroundings (width, open menu, the Tide upsell and the map pane)
 * @returns {object} the selected types, the marks, the spot lists and the chips' props and flags
 */
export function useMapTopicMarks({
  topicSel, toggleTopic, heatOffered, topicChips, locations, locationsById, selectedLoc, labelSpots, spotOf,
  warnCovered, lockedTopicTypes, isMobile, openMapMenu, tideUpsellOpen, tideUpsellId, tidePeekShown, mapPaneRef,
}) {
  // Symbols can only be drawn on a Heat map; a whole-sky or place-less topic marks no place. The marks are the UNION
  // over the selected types, in selection order (a shared place shows its badges in that order).
  const selectedTopicTypes = topicSel.types;
  const markedTopicTypes = heatOffered ? selectedTopicTypes : NO_TOPIC_TYPES;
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
  return {
    selectedTopicTypes, topicMarksDrawn, selectedPlaceMarks, chipSpots, markOnlySpots, topicChipProps,
    skyChips, topicColumnShown, topicChipsKey,
  };
}
