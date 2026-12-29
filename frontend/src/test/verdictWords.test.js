import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SCORE_WORDS, TIDE_WORDS, VERDICT_WORDS,
} from '../utils/verdictWords.js';
import {
  FIELD_KEY_LABEL, NO_NIGHT_VERDICT_SENTENCE, TIDE_AUTO_HINT, everyRegionPoorSentence, regionsPoorSentence,
} from '../utils/verdictSentences.js';

describe('verdictWords', () => {
  // The test that pins the words themselves.
  it('words the three verdicts, keyed by the served tier', () => {
    expect(VERDICT_WORDS).toStrictEqual({ WORTH_IT: 'Worth it', MAYBE: 'Maybe', STAND_DOWN: 'Poor' });
  });

  it('words the sky scores and the tide', () => {
    expect(SCORE_WORDS).toStrictEqual({ STRONG: 'Strong', MODERATE: 'Moderate', WEAK: 'Weak' });
    expect(TIDE_WORDS).toStrictEqual({ GOOD: 'Good', OFF: 'Off' });
  });

  it('builds each sentence around them', () => {
    expect(FIELD_KEY_LABEL).toBe('Colour key: the field runs from Poor to Worth it');
    expect(TIDE_AUTO_HINT).toBe('Auto: shown when the light is Maybe or better and the coast is in view.');
    expect(everyRegionPoorSentence(5, ' in your area'))
      .toBe('Poor in all 5 regions in your area — nothing here is worth the drive on this window.');
    expect(regionsPoorSentence(4, '')).toBe('4 regions are poor for this window — nothing there is worth the drive.');
    expect(NO_NIGHT_VERDICT_SENTENCE).toBe('Each place is rated, but a night has no overall verdict and cannot be the week’s Best bet.');
  });

  it('imports nothing, so no reader of a word can reach d3-geo through it', () => {
    const source = readFileSync(resolve(__dirname, '../utils/verdictWords.js'), 'utf8');
    expect(source).not.toMatch(/^\s*import\b|\bimport\s*\(|^\s*export\s*[*{][^;]*\bfrom\b/m);
  });
});
