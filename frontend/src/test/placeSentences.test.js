import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * What Operations' Locations, Regions and Travel days say of a write. What breaks if these fail: an admin is told
 * the wrong thing about whether a change was saved, or the notice stops naming the place it is about. The module is
 * imported afresh for each test: imported once for the file, Stryker cannot say which test reaches its functions.
 */

let sentences;

beforeEach(async () => {
  vi.resetModules();
  sentences = await import('../utils/placeSentences.js');
});

describe('placeSentences', () => {
  it.each([
    ['refusedSave', ['Bamburgh', 'name taken'], 'Changes to Bamburgh were not saved: name taken'],
    ['refusedAdd', ['Bamburgh', 'name taken'], 'Bamburgh was not added: name taken'],
    ['unknownSave', ['Bamburgh'],
      'Bamburgh: No answer came back, so your changes may have been saved. Reload the page, then check before saving again.'],
    ['unknownAdd', ['Bamburgh'],
      'Bamburgh: No answer came back, so it may have been added. Reload the page, then check before adding it again.'],
    ['unknownNames', ['Bamburgh'],
      'Bamburgh was saved, but its other names may not have been. Reload the page and check them.'],
    ['addedNotRefreshed', ['Bamburgh'],
      'Bamburgh was added, but this list couldn\'t be refreshed. Reload the page to see it.'],
    ['notRefreshed', ['Bamburgh'],
      'Bamburgh was saved, but this list couldn\'t be refreshed. Reload the page before editing it again.'],
    ['refusedNoteSave', ['Bamburgh', 'too long'], 'The access note for Bamburgh was not saved: too long'],
    ['refusedNoteRemove', ['Bamburgh', 'gone'], 'The access note for Bamburgh was not removed: gone'],
    ['unknownNoteSave', ['Bamburgh'],
      'Bamburgh: No answer came back, so its access note may have been saved. Reload the page, then check it.'],
    ['unknownNoteRemove', ['Bamburgh'],
      'Bamburgh: No answer came back, so its access note may have been removed. Reload the page, then check it.'],
  ])('%s names the place and says what is known', (name, args, expected) => {
    expect(sentences[name](...args)).toBe(expected);
  });
});
