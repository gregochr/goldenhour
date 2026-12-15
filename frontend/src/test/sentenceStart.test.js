import { describe, it, expect } from 'vitest';
import { sentenceStart } from '../utils/sentenceStart.js';

describe('sentenceStart', () => {
  it('capitalises the first letter and leaves the rest as it was', () => {
    expect(sentenceStart('high water')).toBe('High water');
    expect(sentenceStart('best Wed sunrise, Craster')).toBe('Best Wed sunrise, Craster');
  });

  it('leaves an already capitalised phrase alone', () => {
    expect(sentenceStart('Mid tide, falling')).toBe('Mid tide, falling');
  });

  it('reads null, undefined and the empty string as empty', () => {
    expect(sentenceStart(null)).toBe('');
    expect(sentenceStart(undefined)).toBe('');
    expect(sentenceStart('')).toBe('');
  });
});
