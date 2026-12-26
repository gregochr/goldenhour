import { describe, it, expect } from 'vitest';
import passwordChecks from '../utils/passwordChecks.js';

const LABELS = [
  'At least 8 characters', 'One uppercase letter', 'One lowercase letter', 'One number',
  'One special character', 'Passwords match',
];
const passes = (password, confirm = password) => passwordChecks(password, confirm)
  .filter((c) => c.ok).map((c) => c.label);

describe('passwordChecks', () => {
  it('lists the six rules in display order', () => {
    expect(passwordChecks('', '').map((c) => c.label)).toEqual(LABELS);
  });

  it('passes nothing for two empty fields, the match included', () => {
    expect(passes('')).toEqual([]);
  });

  it.each([
    ['abcdefg', ['One lowercase letter', 'Passwords match']],
    ['abcdefgh', ['At least 8 characters', 'One lowercase letter', 'Passwords match']],
    ['A', ['One uppercase letter', 'Passwords match']],
    ['7', ['One number', 'Passwords match']],
    ['!', ['One special character', 'Passwords match']],
    [' ', ['One special character', 'Passwords match']],
    ['é', ['One special character', 'Passwords match']],
    ['٣', ['One special character', 'Passwords match']],
    ['Abcdef1!', LABELS],
  ])('judges %j', (password, expected) => {
    expect(passes(password)).toEqual(expected);
  });

  it('wants the second field to be the same', () => {
    expect(passes('Abcdef1!', 'Abcdef1?')).not.toContain('Passwords match');
  });
});
