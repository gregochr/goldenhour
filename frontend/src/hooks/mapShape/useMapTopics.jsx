import { useCallback, useEffect, useRef } from 'react';
import { isHighWaterRow } from '../../utils/mapEvents.js';
import { useTopicSelection } from '../useTopicSelection.js';
import { NO_HOT_TOPICS } from '../../utils/mapViewConstants.js';
import { topicDoorStep } from '../../utils/mapDoorPlans.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapTopics({
  clearedForRow, doorStateOut, eventsOut, pendingTopicAnnounce, props, ratingsOut, setTopicAnnounce,
  topicDataOut, upsellOut, windowStateOut,
}) {
  const { activeMapEvent, mapEvents } = eventsOut;
  const { appliedTopicNonce, spendTopicDoor } = doorStateOut;
  const { eventType } = windowStateOut;
  const { hotTopics, paneVisible, planHandoff } = props;
  const { lockedTopicTypes } = upsellOut;
  const { ratingRetrying } = ratingsOut;
  const { topicChips, topicRoster, topicRowId } = topicDataOut;
  // The High-water row last on screen (for the expiry transition); the selection's own High-water memory
  // (the held types, the auto Big seas) lives in `useTopicSelection`.
  const lastHwRowRef = useRef(null);
  // ⚠️ The announcement is ONE-SHOT. A live region speaks what is in it whenever it is re-shown, so text
  // left in it was re-spoken on every pane re-show, foreign-modal close and retry-line drop. It is
  // cleared when the window row changes, when the pane is hidden, when the retry line takes the region,
  // and after a few seconds. The row-change clear is declared BEFORE the auto-clear below, so on a row
  // change that ends the selection the auto-clear's sentence (set after) is the one that is spoken -
  // once, and then timed out like any other.
  /* eslint-disable react-hooks/set-state-in-effect -- one-shot reconciliations, each ending the condition that fired it */
  useEffect(() => {
    clearedForRow.current = topicRowId;
    setTopicAnnounce('');
  }, [topicRowId]);
  // A move of the window (the High-water jump, its expiry, or a warning's entry step): the sentence is parked in `pendingTopicAnnounce` and
  // spoken here, once, AFTER the row-change clear above has run (declaration order).
  useEffect(() => {
    const pending = pendingTopicAnnounce.current;
    if (!pending) return;
    pendingTopicAnnounce.current = null;
    setTopicAnnounce(pending);
  }, [topicRowId]);
  useEffect(() => { if (!paneVisible) setTopicAnnounce(''); }, [paneVisible]);
  useEffect(() => { if (ratingRetrying) setTopicAnnounce(''); }, [ratingRetrying]);
  // ── The selected hot topics (map-topics-back-plan.md T3): a SET, written only through `useTopicSelection`'s
  // actions (the reader's press, the This week door, the daylight High-water row's arrival and leave, and the
  // reconciliation that drops what is not on the window). The row-change clear above is declared BEFORE this, so a
  // sentence the hook appends on a row change is the one that is spoken, once. ──
  const onHighWaterRow = isHighWaterRow(activeMapEvent);
  // A topic sentence REPLACES the last topic sentence and keeps any parked non-topic prefix ("Window moved ...", "High
  // water has passed ..."), so a live region never re-reads an ever-growing string.
  const lastTopicSentence = useRef('');
  const announceTopic = useCallback((sentence) => {
    if (!sentence) return;
    const previous = lastTopicSentence.current;
    lastTopicSentence.current = sentence;
    setTopicAnnounce((cur) => {
      const base = previous && cur.endsWith(previous) ? cur.slice(0, -previous.length).trimEnd() : cur;
      return base ? `${base} ${sentence}` : sentence;
    });
  }, []);
  const topicSel = useTopicSelection({
    chips: topicChips,
    rowId: topicRowId,
    onHighWaterRow,
    dataReady: mapEvents.length > 0 && Array.isArray(hotTopics) && hotTopics !== NO_HOT_TOPICS && topicRoster.length > 0,
    lockedTypes: lockedTopicTypes,
    announce: announceTopic,
  });
  // ── A door that names a topic (T3, `coming-up-glance-plan.md`): a Coming up weather chip opens the Map at its
  // window with that topic's chip selected. The door gets ONE chance, keyed on the handoff nonce; the nonce is
  // spent (`appliedTopicNonce`) by whichever comes first:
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
      planHandoff, appliedNonce: appliedTopicNonce.current, eventType, activeMapEvent,
      mapEventCount: mapEvents.length, hotTopics, noHotTopics: NO_HOT_TOPICS, topicRosterCount: topicRoster.length,
    });
    if (step === 'skip') return;
    appliedTopicNonce.current = planHandoff.nonce;
    // A LITE reader's tide door lands the Map with NO topic selected and opens nothing (the nonce is spent).
    if (step === 'decide' && !lockedTopicTypes.includes(planHandoff.topicType)
      && topicChips.some((chip) => chip.type === planHandoff.topicType)) {
      pickTopicFromDoor(planHandoff.topicType);
    }
    // `pickTopicFromDoor` is re-made each render; the nonce, the landed row and the chips are the triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planHandoff?.nonce, activeMapEvent, topicChips, eventType, hotTopics, topicRoster]);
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

  return { lastHwRowRef, onHighWaterRow, topicSel };
}