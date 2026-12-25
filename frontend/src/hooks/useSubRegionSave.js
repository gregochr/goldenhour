import { useCallback, useRef, useState } from 'react';
import { persistSubRegions } from '../utils/subRegionSave.js';
import { clearSwrCache } from '../utils/swrCache.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { sameSet, sectionFacts } from '../utils/subRegionFacts.js';
import { ukDateStr } from '../utils/mapDates.js';
import { formatCivilDay, SAVE_FAILED, SAVE_UNKNOWN, savedToast } from '../utils/subRegionCopy.js';
import { useUkDayWatch } from './useUkDayWatch.js';

const LOCKED_CODE = 'SUB_REGIONS_LOCKED';

const heldIds = (state) => state.picks.map((p) => p.areaId);

/** A 4xx says the server changed nothing; a timeout, a 5xx or no answer at all does not. */
const isRefusal = (status) => status >= 400 && status < 500 && status !== 408;

/** Locked since the page loaded, or a concurrent change: close, read again, and say what the reader can do. */
async function explainConflict(err, { read, accept, collapse, setError }) {
  collapse();
  // For the lock the status line then says when the reader can next change; its own words stand in only if the
  // read fails too.
  const day = formatCivilDay(err.response.data?.nextChangeOn);
  const lockedNow = err.response.data?.code === LOCKED_CODE && day;
  const fresh = await read();
  if (fresh) accept(fresh);
  if (!lockedNow) setError(apiErrorMessage(err, SAVE_FAILED));
  else if (!fresh) setError(`You can next change these on ${day}.`);
}

/** No clear answer: the server may have saved. Read the picks before saying anything. */
async function settleLostAnswer(err, { state, draft, read, accept, setConfirming, setError, saved }) {
  const fresh = await read();
  if (fresh && sameSet(heldIds(fresh), draft)) {
    clearSwrCache();
    saved(fresh);
    return;
  }
  setConfirming(false);
  if (!fresh) {
    setError(SAVE_UNKNOWN);
    return;
  }
  // Unchanged picks: nothing saved, so the edit stands. Anything else is a change from elsewhere.
  accept(fresh, { keepDraft: sameSet(heldIds(fresh), heldIds(state)) });
  setError(apiErrorMessage(err, SAVE_FAILED));
}

/**
 * Saving the draft: the confirmation, the busy flag, the toast and what each answer does.
 *
 * <p>While {@code busy} (the PUT is out, or its answer was lost and the picks are being read back) the callers
 * hold every control that would start a new edit. A 409 closes the picker and reads the state again; any other
 * refusal leaves the picker and the edit as they were. A lost answer is settled by reading the picks: it may
 * have saved, and the lock may be running.
 *
 * <p>The server's "if saved today" dates belong to the UK day the state was read, so a state read on an earlier
 * day is read again before either press acts on it, and while the confirmation is up.
 *
 * @param {object} options
 * @param {object|null} options.state the server's state, with the UK day it was read ({@code readOn})
 * @param {number[]} options.draft the area ids to save
 * @param {function} options.accept takes a state the server sent
 * @param {function} options.read asks for the state; resolves null when that fails
 * @param {function} options.collapse closes the picker and returns focus
 * @param {function} options.setError sets the section's error line
 * @param {function} options.onSaved told after a successful save
 */
export function useSubRegionSave({ state, draft, accept, read, collapse, setError, onSaved }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const clearToast = useCallback(() => setToast(null), []);
  // A press waiting on a re-read; a second one must not start another.
  const readingRef = useRef(false);

  function saved(next) {
    accept(next);
    setConfirming(false);
    collapse();
    setToast(savedToast(next));
    onSaved();
  }

  async function doSave() {
    setBusy(true);
    setError('');
    try {
      saved(await persistSubRegions(draft));
    } catch (err) {
      const status = err?.response?.status;
      if (status === 409) {
        setConfirming(false);
        void explainConflict(err, { read, accept, collapse, setError });
      } else if (isRefusal(status)) {
        setConfirming(false);
        setError(apiErrorMessage(err, SAVE_FAILED));
      } else {
        await settleLostAnswer(err, { state, draft, read, accept, setConfirming, setError, saved });
      }
    } finally {
      setBusy(false);
    }
  }

  const isOld = () => state.readOn !== ukDateStr();

  /** Reads today's state, keeping the edit; closes a confirmation the fresh state no longer calls for. */
  async function redate() {
    readingRef.current = true;
    const fresh = await read();
    readingRef.current = false;
    if (!fresh) return null;
    accept(fresh, { keepDraft: true });
    const facts = sectionFacts(fresh, draft, true);
    if (!facts.needsConfirm) setConfirming(false);
    return facts;
  }

  /** Save pressed: ask first when it would stamp a lock, on today's state. */
  async function save(shown) {
    if (!shown.canSave || busy || readingRef.current) return;
    const facts = isOld() ? await redate() : shown;
    if (!facts) setError(SAVE_FAILED);
    else if (facts.needsConfirm) setConfirming(true);
    else if (facts.canSave) void doSave();
  }

  /** Save and lock pressed. A date from an earlier day is replaced first, for the reader to press again. */
  async function confirm() {
    if (busy || readingRef.current) return;
    if (!isOld()) {
      void doSave();
      return;
    }
    if (await redate()) return;
    setConfirming(false);
    setError(SAVE_FAILED);
  }

  useUkDayWatch(confirming && !busy, state?.readOn, redate);

  const keepEditing = () => {
    if (!busy) setConfirming(false);
  };

  return { confirming, setConfirming, keepEditing, busy, toast, clearToast, confirm, save };
}
