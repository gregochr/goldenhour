import { useRef, useState } from 'react';
import { deleteTravelDay } from '../api/travelDayApi.js';

/**
 * Removing one travel range: one request however often it is pressed, its failure kept until the next press. The state
 * lives above the Remove row, so an editor covering the row drops neither the error nor the guard.
 *
 * @param {number} id the range's id
 * @param {object} callbacks
 * @param {() => void} callbacks.onRemoved called after the range was removed (not awaited)
 * @param {(saving: boolean) => void} callbacks.onSavingChange told when the remove starts and ends
 * @returns {{removing: boolean, removeError: string, remove: () => Promise<void>}} the state and the action
 */
export default function useRemoveRange(id, { onRemoved, onSavingChange }) {
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const removeInFlightRef = useRef(false);

  async function remove() {
    if (removeInFlightRef.current) return;
    removeInFlightRef.current = true;
    setRemoving(true);
    onSavingChange(true);
    setRemoveError('');
    try {
      await deleteTravelDay(id);
      void onRemoved();
    } catch {
      setRemoveError('Failed to remove travel range');
    } finally {
      removeInFlightRef.current = false;
      setRemoving(false);
      onSavingChange(false);
    }
  }

  return { removing, removeError, remove };
}
