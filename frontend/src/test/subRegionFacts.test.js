import { describe, it, expect } from 'vitest';
import { draftStillValid, sectionFacts } from '../utils/subRegionFacts.js';
import { FREE_WEEK, LOCKED_FULL, LOCKED_ROOM, OPEN, OVER_LIMIT, makeState } from './subRegionFixtures.js';

const facts = (state, draft, expanded = false) => sectionFacts(state, draft, expanded);

describe('sectionFacts', () => {
  it('gives every fact for an untouched free week', () => {
    const { names, ...rest } = facts(FREE_WEEK, [12, 13]);

    expect(names.get(20)).toBe('Keswick & Borrowdale');
    expect(names.size).toBe(6);
    expect(rest).toStrictEqual({
      pickIds: [12, 13],
      overLimit: false,
      lockedAdd: false,
      readOnly: false,
      nextDay: null,
      removed: [],
      added: [],
      canSave: false,
      needsConfirm: false,
      statusLine: 'You can change these freely until 2 November. After that, once every 30 days.',
      buttonLabel: 'Change',
    });
  });

  it.each([
    ['the same picks in another order', [13, 12], false],
    ['one more', [12, 13, 10], true],
    ['one swapped', [12, 10], true],
    ['one fewer', [12], true],
    ['nothing at all', [], false],
  ])('can save %s: %s', (_name, draft, canSave) => {
    expect(facts(FREE_WEEK, draft).canSave).toBe(canSave);
  });

  it.each([
    ['open, a removal', OPEN, [12], true],
    ['open, an addition', OPEN, [12, 13, 10], false],
    ['the free week, a removal', FREE_WEEK, [12], false],
    ['over the limit, a removal', OVER_LIMIT, [12, 13], false],
  ])('needs a confirmation: %s', (_name, state, draft, needsConfirm) => {
    expect(facts(state, draft).needsConfirm).toBe(needsConfirm);
  });

  it('names what goes and what comes', () => {
    expect(facts(OPEN, [13, 20])).toMatchObject({ removed: [12], added: [20] });
  });

  it('holds Save until a draft over a lowered limit is within it', () => {
    const state = makeState({ picks: [12, 13, 20], limit: 1, status: 'OPEN', overLimit: true });

    expect(facts(state, [12, 13]).canSave).toBe(false);
    expect(facts(state, [12]).canSave).toBe(true);
    expect(facts(state, [12]).overLimit).toBe(true);
  });

  it.each([
    ['locked with the limit held', LOCKED_FULL, { readOnly: true, lockedAdd: false, buttonLabel: 'View' }],
    ['locked with room', LOCKED_ROOM, { readOnly: false, lockedAdd: true, buttonLabel: 'View' }],
    ['over the limit while locked', { ...OVER_LIMIT, status: 'LOCKED' },
      { readOnly: false, lockedAdd: false, buttonLabel: 'Change' }],
  ])('%s', (_name, state, expected) => {
    expect(facts(state, [12])).toMatchObject(expected);
  });

  it('says how many can be added only once a locked reader with room has opened the picker', () => {
    expect(facts(LOCKED_ROOM, [12, 13]).statusLine).toBe('You can next change these on 25 November.');
    expect(facts(LOCKED_ROOM, [12, 13], true).statusLine)
      .toBe('You can add up to 1 more now. Removing one waits until 25 November.');
    expect(facts(LOCKED_FULL, [12, 13, 20], true).statusLine).toBe('You can next change these on 25 November.');
    expect(facts({ ...LOCKED_ROOM, nextChangeOn: null }, [12, 13], true).statusLine).toBeNull();
  });
});

describe('draftStillValid', () => {
  const overLimit = makeState({ picks: [12, 13, 20], limit: 2, status: 'OPEN', overLimit: true });

  it.each([
    ['an addition within the limit', FREE_WEEK, [12, 13, 20], true],
    ['nothing at all', FREE_WEEK, [], false],
    ['an id that is no longer offered', FREE_WEEK, [12, 999], false],
    ['more than the limit', makeState({ picks: [12], limit: 1 }), [12, 13], false],
    ['only removals over a lowered limit', overLimit, [12, 13], true],
    ['a swap over a lowered limit', overLimit, [12, 999], false],
    ['an addition to a locked reader with room', LOCKED_ROOM, [12, 13, 20], true],
    ['a removal by a locked reader', LOCKED_ROOM, [12, 20], false],
    ['a reader who no longer picks', { ...FREE_WEEK, enforced: false }, [12, 13], false],
  ])('answers for %s', (_name, state, draft, expected) => {
    expect(draftStillValid(state, draft)).toBe(expected);
  });
});
