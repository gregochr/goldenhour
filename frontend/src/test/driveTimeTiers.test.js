import { describe, it, expect, vi } from 'vitest';

describe('DRIVE_TIME_TIERS', () => {
  it('offers any distance, then 45 min, 1h 30 and 2h 30 in minutes', async () => {
    vi.resetModules();
    const { DRIVE_TIME_TIERS } = await import('../utils/driveTimeTiers.js');

    expect(DRIVE_TIME_TIERS).toEqual([[0, 'Any'], [45, '45 min'], [90, '1h 30'], [150, '2h 30']]);
  });
});
