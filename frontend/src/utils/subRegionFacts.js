/**
 * What the Settings sub-region section draws, worked out from the server's state and the reader's draft
 * (sub-regions-plan §5.4 S4). Every rule is the server's: this only chooses which of its states is being
 * looked at.
 */
import {
  formatCivilDay, isLockedAdd, lockedAddLine, pickerApplies, settingsStatusLine,
} from './subRegionCopy.js';

/** Whether two id lists hold the same ids, in any order. */
export function sameSet(a, b) {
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

/**
 * Whether the reader's unsaved picks can still be saved on a state read after them: every one is still offered, they
 * fit the limit (over a lowered one, only removals are allowed), and a lock lets them only add to what is held.
 *
 * @param {import('../api/subRegionApi.js').SubRegionState} state an enforced state of a reader who picks
 * @param {number[]} draft the area ids chosen in the picker
 */
export function draftStillValid(state, draft) {
  if (!pickerApplies(state) || draft.length === 0) return false;
  const offered = new Set(state.options.flatMap((r) => r.subRegions.map((s) => s.areaId)));
  if (!draft.every((id) => offered.has(id))) return false;
  const held = state.picks.map((p) => p.areaId);
  const keepsHeld = held.every((id) => draft.includes(id));
  if (state.overLimit === true) return draft.every((id) => held.includes(id));
  return draft.length <= state.limit && (state.status !== 'LOCKED' || keepsHeld);
}

/**
 * The picker's rules for this state.
 *
 * @param {import('../api/subRegionApi.js').SubRegionState} state
 * @param {ReturnType<typeof sectionFacts>} facts
 */
export function pickerSettings(state, facts) {
  const { pickIds, overLimit, lockedAdd, readOnly, nextDay } = facts;
  return {
    options: state.options,
    limit: state.limit,
    mode: readOnly ? 'read' : 'edit',
    lockedIds: lockedAdd ? pickIds : [],
    lockedReason: nextDay ? `Removing one waits until ${nextDay}.` : '',
    removalsOnly: overLimit,
  };
}

/**
 * What the save confirmation names: the server's date and the sub-regions going in and out.
 *
 * @param {import('../api/subRegionApi.js').SubRegionState} state
 * @param {ReturnType<typeof sectionFacts>} facts
 */
export function confirmWords(state, facts) {
  const { added, removed, names } = facts;
  return {
    date: formatCivilDay(state.nextChangeOnIfSavedToday),
    adding: added.map((id) => names.get(id)).filter(Boolean),
    removing: removed.map((id) => names.get(id)).filter(Boolean),
  };
}

/**
 * Which of the section's parts are on screen. Worked out before the section knows whether it draws at all (its
 * effects run either way), so a missing or non-picking state opens nothing.
 *
 * @param {import('../api/subRegionApi.js').SubRegionState|null} state
 * @param {object} view
 * @param {boolean} view.expanded the reader has opened the picker
 * @param {boolean} view.isMobile
 * @param {boolean} view.confirming
 */
export function sectionLayout(state, { expanded, isMobile, confirming }) {
  if (!pickerApplies(state)) return { overlayOpen: confirming };
  const firstChoice = state.status === 'FIRST_CHOICE';
  const sheetOpen = isMobile && expanded && !firstChoice;
  const pickerOpen = firstChoice || expanded;
  return {
    firstChoice,
    sheetOpen,
    overlayOpen: confirming || sheetOpen,
    showPicks: !pickerOpen && state.picks.length > 0,
    showOpen: !firstChoice && !(expanded && !isMobile),
    showDone: !firstChoice && expanded && !isMobile,
    desktopInline: pickerOpen && !isMobile,
    phoneInline: firstChoice && isMobile,
    confirmModal: confirming && !isMobile,
  };
}

/** Whether Settings has a section for this reader at all: enforcement on, a state read, and not an Admin. */
export function sectionIsDrawn(userRole, state) {
  return userRole !== 'ADMIN' && Boolean(state) && state.enforced === true;
}
