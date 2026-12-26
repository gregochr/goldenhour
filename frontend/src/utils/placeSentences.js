/** What the notices of Locations and Regions say. */

/**
 * Whether a write got no answer at all (a timeout or a lost connection): nobody knows then whether it was made.
 *
 * @param {object} err what the request rejected with
 * @returns {boolean} false for a refusal, which is an answer
 */
export const noAnswer = (err) => !err?.response
  && (Boolean(err?.request) || ['ECONNABORTED', 'ERR_NETWORK', 'ETIMEDOUT'].includes(err?.code));

export const refusedSave = (name, message) => `Changes to ${name} were not saved: ${message}`;

export const refusedAdd = (name, message) => `${name} was not added: ${message}`;

export const unknownSave = (name) => `${name}: No answer came back, so your changes may have been saved. `
  + 'Reload the page, then check before saving again.';

export const unknownAdd = (name) => `${name}: No answer came back, so it may have been added. `
  + 'Reload the page, then check before adding it again.';

export const unknownNames = (name) => `${name} was saved, but its other names may not have been. `
  + 'Reload the page and check them.';

export const notRefreshed = (name) => `${name} was saved, but this list couldn't be refreshed. `
  + 'Reload the page before editing it again.';
