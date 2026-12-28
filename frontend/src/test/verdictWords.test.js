import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SCORE_WORDS, TIDE_WORDS, VERDICT_WORDS, everyRegionPoorSentence, fieldKeyLabel, noNightVerdictSentence, regionsPoorSentence, tideAutoHint,
} from '../utils/verdictWords.js';

describe('verdictWords', () => {
  // The one test that types the words: every other one reads them from the module.
  it('words the three verdicts, keyed by the served tier', () => {
    expect(VERDICT_WORDS).toStrictEqual({ WORTH_IT: 'Worth it', MAYBE: 'Maybe', STAND_DOWN: 'Poor' });
  });

  it('words the sky scores and the tide', () => {
    expect(SCORE_WORDS).toStrictEqual({ STRONG: 'Strong', MODERATE: 'Moderate', WEAK: 'Weak' });
    expect(TIDE_WORDS).toStrictEqual({ GOOD: 'Good', OFF: 'Off' });
  });

  it('builds each sentence around them', () => {
    expect(fieldKeyLabel()).toBe('Colour key: the field runs from Poor to Worth it');
    expect(tideAutoHint()).toBe('Auto: shown when the light is Maybe or better and the coast is in view.');
    expect(everyRegionPoorSentence(5, ' in your area'))
      .toBe('Poor in all 5 regions in your area — nothing here is worth the drive on this window.');
    expect(regionsPoorSentence(4, '')).toBe('4 regions are poor for this window — nothing there is worth the drive.');
    expect(noNightVerdictSentence()).toBe('It has no Worth it / Maybe / Poor of its own and cannot be the week’s Best bet.');
  });

  it('imports nothing, so no reader of a word can reach d3-geo through it', () => {
    const source = readFileSync(resolve(__dirname, '../utils/verdictWords.js'), 'utf8');
    expect(source).not.toMatch(/^\s*import\b|\bimport\s*\(|^\s*export\b.*\bfrom\b/m);
  });
});
