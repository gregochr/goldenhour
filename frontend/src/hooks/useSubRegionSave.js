import { useCallback, useState } from 'react';
import { persistSubRegions } from '../utils/subRegionSave.js';
import { clearSwrCache } from '../utils/swrCache.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { draftStillValid, sameSet } from '../utils/subRegionFacts.js';
import {
  CHANGED_ELSEWHERE, formatCivilDay, SAVE_FAILED, SAVE_NOT_YET, SAVE_UNKNOWN, savedToast,
} from '../utils/subRegionCopy.js';
import { useSubRegionRedate } from './useSubRegionRedate.js';
import { useUkDayWatch } from './useUkDayWatch.js';

const LOCKED_CODE = 'SUB_REGIONS_LOCKED';

const heldIds = (state) => state.picks.map((p) => p.areaId);

/** A 4xx says the server changed nothing; a timeout, a 5xx or no answer at all does not. */
const isRefusal = (status) => status >= 400 && status < 500 && status !== 408;

/** Whether there is anything of the reader's own left to save over {@code fresh}; a first choice starts again. */
const worthKeeping = (state, draft, fresh) => state.status !== 'FIRST_CHOICE'
  && !sameSet(draft, heldIds(fresh)) && draftStillValid(fresh, draft);

/**
 * Locked since the page loaded, or a concurrent change: read again and say what the reader can do. A lock closes the
 * picker. A concurrent change leaves it open with the reader's picks only when there is something of theirs left to
 * save: they differ from what is now held and can still be saved, and this was not a first choice.
 */
async function explainConflict(err, { state, draft, read, accept, collapse, setBusy, setError }) {
  // For the lock the status line then says when the reader can next change; its own words stand in only if the
  // read fails too.
  const day = formatCivilDay(err.response.data?.nextChangeOn);
  const locked = err.response.data?.code === LOCKED_CODE;
  if (locked) collapse();
  const lockedNow = locked && day;
  const fresh = await read();
  const keepDraft = !locked && Boolean(fresh) && worthKeeping(state, draft, fresh);
  // Free the controls in the same render that closes the picker: focus cannot land on a disabled button.
  if (!locked) setBusy(false);
  if (!locked && !keepDraft) collapse();
  if (fresh) accept(fresh, { keepDraft });
  if (keepDraft) setError(CHANGED_ELSEWHERE);
  else if (!lockedNow) setError(apiErrorMessage(err, SAVE_FAILED));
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
  // Unchanged picks: the edit stands. Anything else is a change from elsewhere.
  const unchanged = sameSet(heldIds(fresh), heldIds(state));
  accept(fresh, { keepDraft: unchanged });
  // Only a 500 says the save broke. A timeout or a dropped line may still land, and a repeat is no change.
  setError(unchanged && err?.response?.status !== 500 ? SAVE_NOT_YET : apiErrorMessage(err, SAVE_FAILED));
}

/**
 * Saving the draft: the confirmation, the busy flag, the toast and what each answer does.
 *
 * <p>While {@code busy} (the PUT is out, or its answer was lost and the picks are being read back) the callers
 * hold every control that would start a new edit. A 409 reads the state again, and closes the picker unless it was a
 * concurrent change and the reader's picks can still be saved; any other
 * refusal leaves the picker and the edit as they were. A lost answer is settled by reading the picks: it may
 * have saved, and the lock may be running.
 *
 * <p>The server's "if saved today" dates belong to the UK day the state was read, so a state read on an earlier
 * day is read again before either press acts on it ({@code useSubRegionRedate}), and while the confirmation is up.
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
  const { isOld, redate, heldRedate, pressingRef, abandon } = useSubRegionRedate({
    state, draft, read, accept, setConfirming, setBusy,
  });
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
        const explained = explainConflict(err, { state, draft, read, accept, collapse, setBusy, setError });
        // A lock has already closed the picker; a concurrent change holds the controls until the picks are read.
        if (err.response.data?.code !== LOCKED_CODE) await explained;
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

  /** Save pressed: ask first when it would stamp a lock, on today's state. */
  async function save(shown) {
    if (!shown.canSave || busy || pressingRef.current) return;
    const facts = isOld() ? await heldRedate() : shown;
    if (facts === undefined) return;
    if (!facts) setError(SAVE_FAILED);
    else if (facts.needsConfirm) setConfirming(true);
    else if (facts.canSave) void doSave();
  }

  /** Save and lock pressed. A date from an earlier day is replaced first, for the reader to press again. */
  async function confirm() {
    if (busy || pressingRef.current) return;
    if (!isOld()) {
      void doSave();
      return;
    }
    if (await heldRedate() !== null) return;
    setConfirming(false);
    setError(SAVE_FAILED);
  }

  useUkDayWatch(confirming && !busy, state?.readOn, redate);

  const keepEditing = () => {
    if (!busy) setConfirming(false);
  };

  return { confirming, setConfirming, keepEditing, abandon, busy, toast, clearToast, confirm, save };
}
