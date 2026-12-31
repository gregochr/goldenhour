import { describe, it, expect } from 'vitest';
import {
  scoreWord, tideWord, verdictWord, WORTH_IT_THRESHOLD, MAYBE_THRESHOLD,
} from '../utils/verdictWord.js';
import { SCORE_WORDS, TIDE_WORDS, VERDICT_WORDS } from '../utils/verdictWords.js';

describe('verdictWord — pins the thresholds exactly (README "Verdict thresholds")', () => {
  it('pins the thresholds exactly (README "Verdict thresholds")', () => {
    expect(WORTH_IT_THRESHOLD).toBe(3.7);
    expect(MAYBE_THRESHOLD).toBe(2.8);
  });

  it('bands a whole-star rating into Worth it / Maybe / Poor', () => {
    expect(verdictWord(5)).toBe(VERDICT_WORDS.WORTH_IT);
    expect(verdictWord(4)).toBe(VERDICT_WORDS.WORTH_IT);
    expect(verdictWord(3)).toBe(VERDICT_WORDS.MAYBE);
    expect(verdictWord(2)).toBe(VERDICT_WORDS.STAND_DOWN);
    expect(verdictWord(1)).toBe(VERDICT_WORDS.STAND_DOWN);
  });

  it('straddles the exact boundary values', () => {
    expect(verdictWord(3.7)).toBe(VERDICT_WORDS.WORTH_IT);
    expect(verdictWord(3.699)).toBe(VERDICT_WORDS.MAYBE);
    expect(verdictWord(2.8)).toBe(VERDICT_WORDS.MAYBE);
    expect(verdictWord(2.799)).toBe(VERDICT_WORDS.STAND_DOWN);
  });

  it('returns null for an absent or non-finite rating, never a false verdict', () => {
    expect(verdictWord(null)).toBeNull();
    expect(verdictWord(undefined)).toBeNull();
    expect(verdictWord(NaN)).toBeNull();
  });
});

describe('scoreWord', () => {
  const { STRONG, MODERATE, WEAK } = SCORE_WORDS;

  // 4 on the colour scale is 72 for Red Sky and 73.75 for Golden Hour; 3 is 55 for both.
  // The backend's twin of the 55 boundary is `WeakScoresCap.WEAK_BELOW` (service/evaluation): nothing
  // fails across the two, so change them together.
  it.each([
    ['fiery', 0, WEAK], ['fiery', 54, WEAK], ['fiery', 55, MODERATE], ['fiery', 71, MODERATE], ['fiery', 72, STRONG],
    ['fiery', 73, STRONG], ['fiery', 100, STRONG],
    ['golden', 54, WEAK], ['golden', 55, MODERATE], ['golden', 71, MODERATE], ['golden', 72, MODERATE],
    ['golden', 73, MODERATE], ['golden', 74, STRONG],
  ])('words a %s score of %s as %s', (metric, value, word) => {
    expect(scoreWord(value, metric)).toBe(word);
  });

  it.each([null, undefined, NaN])('says nothing for a score of %s', (value) => {
    expect(scoreWord(value, 'fiery')).toBeNull();
  });
});

describe('tideWord', () => {
  it.each([[true, TIDE_WORDS.GOOD], [false, TIDE_WORDS.OFF], [null, null], [undefined, null]])(
    'words a served verdict of %s as %s',
    (good, word) => {
      expect(tideWord(good)).toBe(word);
    },
  );
});
