/** What the notices of Locations, Regions and Travel days say of a write. */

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

export const UNANSWERED_REMOVE = 'No answer came back, so it may have been removed.';

export const addedNotRefreshed = (name) => `${name} was added, but this list couldn't be refreshed. `
  + 'Reload the page to see it.';

export const notRefreshed = (name) => `${name} was saved, but this list couldn't be refreshed. `
  + 'Reload the page before editing it again.';
