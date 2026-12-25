import { describe, expect, it } from 'vitest';
import { EMAIL_PATTERN } from '../utils/emailPattern.js';

describe('EMAIL_PATTERN', () => {
  it.each([
    'a@b.co',
    'jane.smith+tag@sub.example.co.uk',
    'a@.b.c',
    'a@b..c',
    'a@..b',
    'a@b..',
    'a@b.c.',
    '"quoted"@example.com',
    'jörg@exämple.de',
  ])('accepts %j', (address) => {
    expect(EMAIL_PATTERN.test(address)).toBe(true);
  });

  it.each([
    '',
    'a',
    'a@b',
    '@b.co',
    'a@',
    'a@.b',
    'a@b.',
    'a@.',
    'a@@b.co',
    'a@b@c.co',
    'a b@c.co',
    'a@b c.co',
    'a@b.c o',
    ' a@b.co',
    'a@b.co ',
    'a@b.co\n',
    'a.b.co',
  ])('rejects %j', (address) => {
    expect(EMAIL_PATTERN.test(address)).toBe(false);
  });

  it('refuses a long run of dots ending in a space without backtracking through it', () => {
    const hostile = `a@${'.'.repeat(100_000)} `;
    const started = performance.now();

    expect(EMAIL_PATTERN.test(hostile)).toBe(false);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
