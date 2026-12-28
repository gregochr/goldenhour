import { describe, it, expect } from 'vitest';
import {
  FLOORS, floorLabel, markKeyFor, normaliseFloor, ratingFace, speaksWords, usesStandout,
} from '../utils/ratingFace.js';
import { FLOOR_WORDS, STANDOUT_WORD, VERDICT_WORDS } from '../utils/verdictWords.js';

const { WORTH_IT, MAYBE, STAND_DOWN } = VERDICT_WORDS;

describe('speaksWords', () => {
  it.each([
    ['SUNRISE', false, true],
    ['SUNSET', false, true],
    ['HIGH_WATER', false, true],
    ['SUNSET', true, false],
    ['SUNRISE', true, false],
    ['ASTRO', false, true],
    ['AURORA', false, true],
    // An ended night is only the one still on screen, and keeps its words (night-words-plan.md N1).
    ['ASTRO', true, true],
    ['AURORA', true, true],
  ])('%s, past %s -> %s', (eventType, past, expected) => {
    expect(speaksWords({ eventType, past })).toBe(expected);
  });
});

describe('ratingFace in words', () => {
  it.each([
    [5, 'standout', WORTH_IT, STANDOUT_WORD, `${WORTH_IT}, ${STANDOUT_WORD}`],
    [4, 'worth-it', WORTH_IT, WORTH_IT, WORTH_IT],
    [3, 'maybe', MAYBE, MAYBE, MAYBE],
    [2, 'poor', STAND_DOWN, STAND_DOWN, STAND_DOWN],
    [1, 'poor', STAND_DOWN, STAND_DOWN, STAND_DOWN],
  ])('%s -> the %s mark', (rating, mark, word, text, spoken) => {
    expect(ratingFace(rating, true)).toEqual({ mark, word, standout: rating === 5, text, spoken });
  });
});

describe('the Standout, by kind (night-words-plan.md N10)', () => {
  it.each([['SUNRISE', true], ['SUNSET', true], ['AURORA', true], ['ASTRO', false], [undefined, true]])(
    '%s uses it: %s',
    (eventType, uses) => {
      expect(usesStandout(eventType)).toBe(uses);
    },
  );

  it('reads a 5 on a dark-sky night as an ordinary Worth it, with the ordinary mark', () => {
    expect(ratingFace(5, true, 'ASTRO'))
      .toEqual({ mark: 'worth-it', word: WORTH_IT, standout: false, text: WORTH_IT, spoken: WORTH_IT });
  });

  it('keeps it for a 5 on an aurora night', () => {
    expect(ratingFace(5, true, 'AURORA')).toMatchObject({ mark: 'standout', spoken: `${WORTH_IT}, ${STANDOUT_WORD}` });
  });
});

describe('ratingFace in stars', () => {
  it('keeps the figure and draws no mark', () => {
    expect(ratingFace(5, false)).toEqual({ mark: null, word: null, standout: false, text: '5★', spoken: '5 stars' });
  });

  it('speaks one star in the singular', () => {
    expect(ratingFace(1, false).spoken).toBe('1 star');
  });
});

describe('the mark key', () => {
  it('lists the four marks best first, each rating wearing its own', () => {
    expect(markKeyFor('SUNSET').map(({ rating, label }) => [ratingFace(rating, true).mark, label])).toEqual([
      ['standout', STANDOUT_WORD], ['worth-it', WORTH_IT], ['maybe', MAYBE], ['poor', STAND_DOWN],
    ]);
  });

  it('lists no Standout on a dark-sky night', () => {
    expect(markKeyFor('ASTRO').map((row) => row.label)).toEqual([WORTH_IT, MAYBE, STAND_DOWN]);
    expect(markKeyFor('AURORA')).toHaveLength(4);
  });
});

describe('the star floors', () => {
  it.each([[1, 1], [2, 1], [3, 3], [4, 4], [5, 4]])('a stored %s is %s', (stored, normal) => {
    expect(normaliseFloor(stored)).toBe(normal);
  });

  it('labels the three floors in words for sunrise and sunset', () => {
    expect(FLOORS.map((floor) => floorLabel(floor, true)))
      .toEqual([FLOOR_WORDS.ANY, FLOOR_WORDS.MAYBE_UP, FLOOR_WORDS.WORTH_IT]);
  });

  it('labels the same floors in stars on a past window', () => {
    expect(FLOORS.map((floor) => floorLabel(floor, false))).toEqual(['1★+', '3★+', '4★+']);
  });

  it('labels a stored 2 or 5 as the floor it becomes', () => {
    expect([floorLabel(2, true), floorLabel(5, false)]).toEqual([FLOOR_WORDS.ANY, '4★+']);
  });
});
