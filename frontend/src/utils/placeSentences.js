/** What the notices of Locations and Regions say. */

/**
 * Whether a write got no answer at all (a timeout, a lost connection, or a gateway's 502, 503 or 504 in the server's
 * place): nobody knows then whether it was made.
 *
 * @param {object} err what the request rejected with
 * @returns {boolean} false for a refusal, which is an answer
 */
export function noAnswer(err) {
  if (err?.response) return [502, 503, 504].includes(err.response.status);
  return Boolean(err?.request) || ['ECONNABORTED', 'ERR_NETWORK', 'ETIMEDOUT'].includes(err?.code);
}

export const refusedSave = (name, message) => `Changes to ${name} were not saved: ${message}`;

export const refusedAdd = (name, message) => `${name} was not added: ${message}`;

export const unknownSave = (name) => `${name}: No answer came back, so your changes may have been saved. `
  + 'Reload the page, then check before saving again.';

export const unknownAdd = (name) => `${name}: No answer came back, so it may have been added. `
  + 'Reload the page, then check before adding it again.';

export const unknownNames = (name) => `${name} was saved, but its other names may not have been. `
  + 'Reload the page and check them.';

/** Under a form still open: the same doubt, without the name it already shows. */
export const UNANSWERED_SAVE = 'No answer came back, so your changes may have been saved. '
  + 'Check the list before saving again.';

export const UNANSWERED_ADD = 'No answer came back, so it may have been added. Check the list before adding it again.';

export const addedNotRefreshed = (name) => `${name} was added, but this list couldn't be refreshed. `
  + 'Reload the page to see it.';

export const notRefreshed = (name) => `${name} was saved, but this list couldn't be refreshed. `
  + 'Reload the page before editing it again.';

export const refusedNoteSave = (name, message) => `The access note for ${name} was not saved: ${message}`;

export const refusedNoteRemove = (name, message) => `The access note for ${name} was not removed: ${message}`;

export const unknownNoteSave = (name) => `${name}: No answer came back, so its access note may have been saved. `
  + 'Reload the page, then check it.';

export const unknownNoteRemove = (name) => `${name}: No answer came back, so its access note may have been removed. `
  + 'Reload the page, then check it.';

/** Under the note's form, still open. */
export const UNANSWERED_NOTE_SAVE = 'No answer came back, so the note may have been saved. '
  + 'Reload the page, then check it before saving again.';

export const UNANSWERED_NOTE_REMOVE = 'No answer came back, so the note may have been removed. '
  + 'Reload the page, then check it.';
