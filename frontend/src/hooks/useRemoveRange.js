import { useEffect, useRef } from 'react';
import { deleteTravelDay } from '../api/travelDayApi.js';
import useTravelWrites from './useTravelWrites.js';
import {
  isWriteOut, reportGone, reportRefusal, setRemovalRefused, setRemoved, trackWrite,
} from '../utils/travelWrites.js';
import { noAnswer } from '../utils/noAnswer.js';
import { UNANSWERED_REMOVE } from '../utils/placeSentences.js';

/**
 * Removing one travel range: one request however often it is pressed. The request and its refusal live in
 * {@code utils/travelWrites.js}, so they outlive the panel and the view.
 *
 * <p>A panel that goes while its removal is out lets go of the saving flag at once, and the answer then leaves that
 * flag alone (another panel may hold it).
 *
 * @param {number} id the range's id
 * @param {object} args
 * @param {boolean} args.held whether an earlier view's removal of this range is still to be read back
 * @param {{startDate: string, endDate: string}} args.days the range's days, to name one found already removed
 * @param {() => void} args.onRemoved called after the range was removed, or found gone (not awaited)
 * @param {(saving: boolean) => void} args.onSavingChange told when the remove starts and ends
 * @param {() => void} args.onUnanswered reads the list again after a removal that had no answer
 * @returns {{removing: boolean, removeError: string, remove: () => Promise<void>}} the state and the action
 */
export default function useRemoveRange(id, {
  held, days, onRemoved, onSavingChange, onUnanswered,
}) {
  const { out, failed, refusals } = useTravelWrites();
  const holdsSavingRef = useRef(false);
  const removing = held || out.some((write) => write.kind === 'remove' && write.id === id);

  useEffect(() => () => {
    if (holdsSavingRef.current) {
      holdsSavingRef.current = false;
      onSavingChange(false);
    }
  }, [onSavingChange]);

  async function remove() {
    if (held || isWriteOut('remove', id)) return;
    setRemovalRefused(id, false);
    holdsSavingRef.current = true;
    onSavingChange(true);
    try {
      await trackWrite('remove', id, deleteTravelDay(id));
      setRemoved(id);
      void onRemoved();
    } catch (err) {
      if (err?.response?.status === 404) {
        reportGone(id, days);
        void onRemoved();
      } else if (noAnswer(err)) {
        // It may have been made, so it is no "failed": kept with its days, to be said even once the range has gone.
        reportRefusal({
          kind: 'remove', id, days, message: UNANSWERED_REMOVE, unanswered: true,
        });
        onUnanswered();
      } else {
        setRemovalRefused(id, true);
      }
    } finally {
      if (holdsSavingRef.current) {
        holdsSavingRef.current = false;
        onSavingChange(false);
      }
    }
  }

  let removeError = failed.includes(id) ? 'Failed to remove travel range' : '';
  if (refusals.some((refusal) => refusal.kind === 'remove' && refusal.id === id)) removeError = UNANSWERED_REMOVE;
  return { removing, removeError, remove };
}
