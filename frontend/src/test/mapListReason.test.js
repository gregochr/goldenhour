import { describe, it, expect } from 'vitest';
import { LIST_REASON, listUnavailableReason } from '../utils/mapListReason.js';

/** The exact words the greyed List button gives for each window that has no Plan card. */
describe('listUnavailableReason', () => {
  const solar = { kind: 'solar', past: false, served: true };

  it('has no reason when a card exists', () => {
    expect(listUnavailableReason(solar, { key: 'k' })).toBeNull();
  });

  it.each([
    ['no window at all', null, LIST_REASON.NO_WINDOW],
    ['a past window', { ...solar, past: true }, LIST_REASON.PAST],
    ['an unscored night', { kind: 'astro', night: {}, scored: false }, LIST_REASON.UNSCORED],
    ['an aurora not rated yet', { kind: 'aur', eventType: 'AURORA', night: {}, scored: false }, LIST_REASON.AURORA_UNRATED],
    ['a scored night whose rows are on their way', { kind: 'aur', night: {}, scored: true }, LIST_REASON.LOADING],
    ['High water', { kind: 'hw' }, LIST_REASON.NO_CARD],
    ['a D-13 filler', { ...solar, served: false }, LIST_REASON.FILLER],
    ['a served window with no card (a travel day)', solar, LIST_REASON.NO_CARD],
  ])('says the exact reason for %s', (_name, event, reason) => {
    expect(listUnavailableReason(event, null)).toBe(reason);
  });

  it('says a scored night\'s rows could not load while its request is being asked again', () => {
    expect(listUnavailableReason({ kind: 'astro', night: {}, scored: true }, null, true)).toBe(LIST_REASON.FAILED);
  });

  it('keeps the reasons distinct', () => {
    expect(new Set(Object.values(LIST_REASON)).size).toBe(8);
  });
});
