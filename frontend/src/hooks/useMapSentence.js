import {
  useCallback, useEffect, useRef, useState,
} from 'react';
import { TOPIC_ANNOUNCE_MS } from '../utils/mapViewConstants.js';

/**
 * The one sentence in the map's status region, moved out of {@code MapView} (mapview-split-plan.md, M18). What the
 * region shows, and what outranks the sentence, is `components/map/MapStatusAndDoors.jsx`'s. Three hooks, each called
 * where its code was, because the order of the effects is behaviour.
 */

/**
 * The sentence's state and the two refs that travel with it.
 *
 * @returns {{topicAnnounce: string, setTopicAnnounce: Function, clearedForRow: object, pendingTopicAnnounceRef: object}}
 *          the sentence; {@code clearedForRow}, the window row the region was last cleared for (it differs from the
 *          active row only in the changing commit); {@code pendingTopicAnnounceRef}, a sentence parked for the next row
 */
export function useMapSentenceState() {
  const [topicAnnounce, setTopicAnnounce] = useState('');
  const clearedForRow = useRef(null);
  const pendingTopicAnnounceRef = useRef(null);
  return {
    topicAnnounce, setTopicAnnounce, clearedForRow, pendingTopicAnnounceRef,
  };
}

/**
 * Drops the sentence when it no longer applies, speaks the parked one, and returns the writer for topic sentences.
 *
 * @param {object} args {@code topicRowId}, the window row's id; {@code paneVisible}; {@code ratingRetrying}; and the
 *        state and refs of {@link useMapSentenceState}
 * @returns {{announceTopic: Function}} appends a topic sentence in place of the last one
 */
export function useMapSentenceClears({
  topicRowId, paneVisible, ratingRetrying, setTopicAnnounce, clearedForRowRef, pendingTopicAnnounceRef,
}) {
  // ⚠️ The announcement is ONE-SHOT. A live region speaks what is in it whenever it is re-shown, so text
  // left in it was re-spoken on every pane re-show, foreign-modal close and retry-line drop. It is
  // cleared when the window row changes, when the pane is hidden, when the retry line takes the region,
  // and after a few seconds. The row-change clear runs BEFORE the topic selection's own effects (`useTopicSelection`,
  // called after this hook, through `useMapTopics`), so on a row change that ends the selection the sentence that hook
  // says is the one that is spoken - once, and then timed out like any other.
  useEffect(() => {
    clearedForRowRef.current = topicRowId;
    setTopicAnnounce('');
  }, [topicRowId, clearedForRowRef, setTopicAnnounce]);
  // A move of the window (the High-water jump, its expiry, or a warning's entry step): the sentence is parked in `pendingTopicAnnounceRef` and
  // spoken here, once, AFTER the row-change clear above has run (declaration order).
  useEffect(() => {
    const pending = pendingTopicAnnounceRef.current;
    // Between a row going and the next one landing there is no window: said then, the next row's clear would wipe it.
    if (!pending || topicRowId == null) return;
    pendingTopicAnnounceRef.current = null;
    setTopicAnnounce(pending);
  }, [topicRowId, pendingTopicAnnounceRef, setTopicAnnounce]);
  useEffect(() => { if (!paneVisible) setTopicAnnounce(''); }, [paneVisible, setTopicAnnounce]);
  useEffect(() => { if (ratingRetrying) setTopicAnnounce(''); }, [ratingRetrying, setTopicAnnounce]);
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
  }, [setTopicAnnounce]);
  return { announceTopic };
}

/**
 * Takes the sentence down a few seconds after it was spoken.
 *
 * @param {object} args {@code topicAnnounce} and {@code setTopicAnnounce}
 */
export function useMapSentenceTimeout({ topicAnnounce, setTopicAnnounce }) {
  useEffect(() => {
    if (!topicAnnounce) return undefined;
    const timer = setTimeout(() => setTopicAnnounce(''), TOPIC_ANNOUNCE_MS);
    return () => clearTimeout(timer);
  }, [topicAnnounce, setTopicAnnounce]);
}
