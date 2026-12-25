/**
 * What the Settings sub-region section draws, worked out from the server's state and the reader's draft
 * (sub-regions-plan §5.4 S4). Every rule is the server's: this only chooses which of its states is being
 * looked at.
 */
import { formatCivilDay, isLockedAdd, lockedAddLine, settingsStatusLine } from './subRegionCopy.js';

/** Whether two id lists hold the same ids, in any order. */
function sameSet(a, b) {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/**
 * @param {import('../api/subRegionApi.js').SubRegionState} state an enforced state of a reader who picks
 * @param {number[]} draft the area ids chosen in the picker
 * @param {boolean} expanded whether the reader has opened the picker
 */
export function sectionFacts(state, draft, expanded) {
  const { picks, limit, options } = state;
  const pickIds = picks.map((p) => p.areaId);
  const overLimit = state.overLimit === true;
  const locked = state.status === 'LOCKED';
  const lockedAdd = isLockedAdd(state);
  const readOnly = locked && !lockedAdd && !overLimit;
  const nextDay = formatCivilDay(state.nextChangeOn);
  const names = new Map(options.flatMap((r) => r.subRegions.map((s) => [s.areaId, s.name])));

  const removed = pickIds.filter((id) => !draft.includes(id));
  const added = draft.filter((id) => !pickIds.includes(id));
  // Over a lowered limit a save is a removal down to the limit or below; the server refuses more than the
  // limit, so Save waits until the draft is within it.
  const withinLimit = !overLimit || draft.length <= limit;
  const canSave = draft.length > 0 && withinLimit && !sameSet(draft, pickIds);
  // A save stamps a lock only from OPEN, and only when it swaps something out (plan §4.3).
  const needsConfirm = state.status === 'OPEN' && !overLimit && removed.length > 0;

  let statusLine = settingsStatusLine(state);
  if (expanded && lockedAdd && nextDay) statusLine = lockedAddLine(state);

  // A locked reader's button is View even when adding is still allowed inside (the handoff's table).
  const buttonLabel = locked && !overLimit ? 'View' : 'Change';

  return {
    pickIds, overLimit, lockedAdd, readOnly, nextDay, names, removed, added, canSave, needsConfirm,
    statusLine, buttonLabel,
  };
}
