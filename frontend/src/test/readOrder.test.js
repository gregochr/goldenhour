import { describe, expect, it } from 'vitest';
import readOrder from '../utils/readOrder.js';

describe('readOrder', () => {
  it('uses the newest read and refuses the one it overtook, but lets a used read be asked again', () => {
    const order = readOrder();
    const older = order.start();
    const newer = order.start();

    expect(newer()).toBe(true);
    expect(newer()).toBe(true);
    expect(older()).toBe(false);
  });
});
