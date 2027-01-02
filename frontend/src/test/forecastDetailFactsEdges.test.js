import { describe, it, expect, vi } from 'vitest';

async function fresh() {
  vi.resetModules();
  return import('../utils/forecastDetailFacts.js');
}

describe('forecastDetailFacts edges', () => {
  it('gives no stamp for a run time that is not a time', async () => {
    const mod = await fresh();
    expect(mod.checkedStamp({ forecastRunAt: 'garbage' })).toBeNull();
  });
});
