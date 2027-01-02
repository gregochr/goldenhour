import { describe, expect, it } from 'vitest';
import { isProRole } from '../utils/roles.js';

describe('isProRole', () => {
  it.each([
    ['ADMIN', true],
    ['PRO_USER', true],
    ['LITE_USER', false],
    ['SOMETHING_ELSE', false],
    ['', false],
    [null, false],
    [undefined, false],
  ])('%s is %s', (role, pro) => {
    expect(isProRole(role)).toBe(pro);
  });
});
