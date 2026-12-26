import { describe, it, expect } from 'vitest';
import { compareText } from '../utils/compareText.js';

describe('compareText orders exactly as the default sort does', () => {
  it.each([
    ['capitals before lower case', ['b', 'a', 'B', 'A', 'Z', 'z']],
    ['digits as text, not as numbers', ['10', '9', '1', '100', '09', 2, 11]],
    ['accents after plain letters', ['é', 'e', 'f', 'É', 'E', 'z']],
    ['equal values', ['b', 'a', 'b', 'a', 'a']],
    ['empty strings and prefixes', ['', 'a', '', 'aa', ' ', 'a ']],
    ['ISO dates and times', ['2026-10-02', '2026-09-30', '2027-01-01', '09:05', '23:00', '00:00']],
    ['numbers, null and undefined', [10, undefined, 9, null, -1, -2, undefined, 'm', 'o']],
    ['astral and private-use code units', ['\u{1F30C}', '\uE000', 'a']],
  ])('%s', (_label, values) => {
    expect([...values].sort(compareText)).toEqual([...values].sort());
  });

  it('answers 0 for equal text, and the sign of the pair otherwise', () => {
    expect(compareText('a', 'a')).toBe(0);
    expect(compareText('a', 'b')).toBe(-1);
    expect(compareText('b', 'a')).toBe(1);
    expect(compareText('10', '9')).toBe(-1);
    expect(compareText(10, 9)).toBe(-1);
  });
});
