/**
 * Words for the sub-region picker (sub-regions-plan §5.4 S4). Everything the server decides arrives in
 * the GET: this file only spells it. No date arithmetic lives here: a date is formatted, never
 * computed (backend-heavy).
 */

import { formatDate } from './intlFormat.js';

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/**
 * A count as a word for one to ten ("three"), as digits beyond that.
 *
 * @param {number} n
 * @returns {string}
 */
export function limitAsWord(n) {
  return Number.isInteger(n) && n >= 1 && n <= 10 ? NUMBER_WORDS[n] : String(n);
}

/**
 * A civil date from the server ("2026-11-02") as "2 November". Read as the UTC calendar day it names,
 * so the reader's own zone cannot move it.
 *
 * @param {string|null|undefined} civilDate ISO date, YYYY-MM-DD
 * @returns {string|null} the "D Month" form, or null when absent or malformed
 */
export function formatCivilDay(civilDate) {
  if (typeof civilDate !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(civilDate);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return null;
  return formatDate(date, 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/**
 * The line that says when picks can be changed freely, before and during the first week.
 *
 * @param {string|null|undefined} freeUntil the civil date the grace ends
 * @param {string} [subject] what is changed: "these" in Settings, "your sub-regions" on the Map
 * @returns {string|null}
 */
export function freeUntilLine(freeUntil, subject = 'these') {
  const day = formatCivilDay(freeUntil);
  return day ? `You can change ${subject} freely until ${day}. After that, once every 30 days.` : null;
}

/**
 * The rule line on the registration step and the sign-in prompt, from the GET alone.
 *
 * @param {import('../api/subRegionApi.js').SubRegionState} state
 * @returns {string|null}
 */
export function firstChoiceRuleLine(state, subject = 'these') {
  const free = freeUntilLine(state.freeUntilIfChosenToday ?? state.freeUntil, subject);
  if (free) return free;
  const next = formatCivilDay(state.nextChangeOnIfSavedToday);
  return next ? `Saving starts a 30-day lock. You can next change ${subject} on ${next}.` : null;
}

/**
 * The line under the picks in Settings, one per status (handoff A4).
 *
 * @param {import('../api/subRegionApi.js').SubRegionState} state
 * @param {string} [subject] what is changed: "these" in Settings (unchanged), "your sub-regions" on the Map
 * @returns {string|null}
 */
export function settingsStatusLine(state, subject = 'these') {
  if (state.overLimit) {
    const n = state.picks.length;
    return `You have ${n} chosen, and the limit is now ${state.limit}. Remove ${n - state.limit} to carry on; this doesn't start a lock.`;
  }
  switch (state.status) {
    case 'FIRST_CHOICE':
      return firstChoiceRuleLine(state, subject);
    case 'FREE_UNTIL':
      return freeUntilLine(state.freeUntil, subject);
    case 'OPEN':
      return 'You can change your sub-regions now. Removing one starts a 30-day lock.';
    case 'LOCKED': {
      const day = formatCivilDay(state.nextChangeOn);
      return day ? `You can next change ${subject} on ${day}.` : null;
    }
    default:
      return null;
  }
}

/**
 * Whether a locked reader can still add: locked, not over the limit, and under it (plan §4.3: nothing is
 * swapped out). The one predicate Settings and the Map both ask.
 *
 * @param {import('../api/subRegionApi.js').SubRegionState} state
 * @returns {boolean}
 */
export function isLockedAdd(state) {
  return state.status === 'LOCKED' && state.overLimit !== true && state.picks.length < state.limit;
}

/**
 * The line for a locked reader with room: how many more can be added, and when removing is allowed again.
 *
 * @param {import('../api/subRegionApi.js').SubRegionState} state
 * @returns {string|null} null when the server gave no date
 */
export function lockedAddLine(state) {
  const day = formatCivilDay(state.nextChangeOn);
  if (!day) return null;
  return `You can add up to ${state.limit - state.picks.length} more now. Removing one waits until ${day}.`;
}

/**
 * Picks grouped by region, regions in the order first met.
 *
 * @param {Array<{areaId: number, name: string, regionName: string}>} picks
 * @returns {Array<{regionName: string, names: string[]}>}
 */
export function groupPicksByRegion(picks) {
  const groups = new Map();
  for (const pick of picks) {
    const key = pick.regionName ?? '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(pick.name);
  }
  return [...groups.entries()].map(([regionName, names]) => ({ regionName, names }));
}

/**
 * Whether the sub-region picker is in play at all: enforcement on, and a reader who picks.
 *
 * @param {import('../api/subRegionApi.js').SubRegionState|null|undefined} state
 * @returns {boolean}
 */
export function pickerApplies(state) {
  return Boolean(state) && state.enforced === true && state.status !== 'NOT_APPLICABLE';
}

/** The toast after a save that started no lock (the free week). */
export const SAVED_TOAST = 'Sub-regions saved.';

/** A concurrent change, with the reader's own picks still in the picker: a reload would lose them. */
export const CHANGED_ELSEWHERE = 'Your sub-regions were changed elsewhere. Check your picks and save again.';

/** The toast when a save fails for any reason the server did not word. */
export const SAVE_FAILED = "Couldn't save your sub-regions. Try again.";

/** The line when a save's answer was lost and the picks read back as they were: it may yet land. */
export const SAVE_NOT_YET = "Your sub-regions haven't changed yet. Try again.";

/** The line when a save's answer was lost and the picks could not be read back either. */
export const SAVE_UNKNOWN = "We couldn't check whether your sub-regions saved. Close Settings and open it again to see.";

/**
 * The toast after a save, from the state the PUT returned.
 *
 * @param {import('../api/subRegionApi.js').SubRegionState} state
 * @returns {string}
 */
export function savedToast(state) {
  if (state.status === 'LOCKED') {
    const day = formatCivilDay(state.nextChangeOn);
    if (day) return `Sub-regions saved. You can next change them on ${day}.`;
  }
  if (state.status === 'FREE_UNTIL') {
    // A grace-week save stamps too: say when the lock after the free week ends.
    const free = formatCivilDay(state.freeUntil);
    const next = formatCivilDay(state.nextChangeOnIfSavedToday);
    if (free && next) return `Sub-regions saved. After ${free} you can next change them on ${next}.`;
  }
  return SAVED_TOAST;
}
