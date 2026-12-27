import { describe, it, expect } from 'vitest';
import { requireSession } from '../utils/sessionAnswer.js';

describe('a sign-in answered with nothing', () => {
  it('is refused as unreachable, not as a crash', () => {
    expect(() => requireSession(undefined)).toThrow('reach');
  });
});
