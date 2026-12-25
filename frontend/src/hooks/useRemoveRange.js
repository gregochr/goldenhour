import { useEffect, useRef, useState } from 'react';
import { deleteTravelDay } from '../api/travelDayApi.js';

/**
 * Removing one travel range: one request however often it is pressed, its failure kept until the next press. The state
 * lives above the Remove row, so an editor covering the row drops neither the error nor the guard, and the guard itself
 * is the view's ({@code removals}), so it outlives the panel.
 *
 * <p>A panel that goes while its removal is out lets go of the saving flag at once. The answer then touches neither
 * that flag (another panel may hold it) nor this panel: a failure goes to {@code onFailedUnseen}.
 *
 * @param {number} id the range's id
 * @param {object} args
 * @param {object} args.removals the view's removals (see {@link useRemovals})
 * @param {() => void} args.onRemoved called after the range was removed (not awaited)
 * @param {(message: string) => void} [args.onFailedUnseen] told of a failure after this panel has gone
 * @param {(saving: boolean) => void} args.onSavingChange told when the remove starts and ends
 * @returns {{removing: boolean, removeError: string, remove: () => Promise<void>}} the state and the action
 */
export default function useRemoveRange(id, {
  removals, onRemoved, onFailedUnseen, onSavingChange,
}) {
  const [removeError, setRemoveError] = useState('');
  const mountedRef = useRef(false);
  const holdsSavingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (holdsSavingRef.current) {
        holdsSavingRef.current = false;
        onSavingChange(false);
      }
    };
  }, [onSavingChange]);

  async function remove() {
    if (!removals.begin(id)) return;
    holdsSavingRef.current = true;
    onSavingChange(true);
    setRemoveError('');
    try {
      await deleteTravelDay(id);
      void onRemoved();
    } catch {
      const message = 'Failed to remove travel range';
      if (mountedRef.current) setRemoveError(message);
      else onFailedUnseen?.(message);
    } finally {
      removals.end(id);
      if (holdsSavingRef.current) {
        holdsSavingRef.current = false;
        onSavingChange(false);
      }
    }
  }

  return { removing: removals.busy.has(id), removeError, remove };
}
