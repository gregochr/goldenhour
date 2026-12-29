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

  it('shows the bluebell badge from a score of exactly 2, and not below it', async () => {
    const mod = await fresh();
    const at2 = mod.detailBadges({ bluebellScore: 2 }, { eventType: 'SUNRISE', isPro: true });
    expect(at2.map((b) => b.key)).toContain('bluebell');
    expect(at2.find((b) => b.key === 'bluebell').tone).toBe('indigo');
    const at1 = mod.detailBadges({ bluebellScore: 1 }, { eventType: 'SUNRISE', isPro: true });
    expect(at1.map((b) => b.key)).not.toContain('bluebell');
    const lite = mod.detailBadges({ bluebellScore: 2 }, { eventType: 'SUNRISE', isPro: false });
    expect(lite.find((b) => b.key === 'bluebell').locked).toBe(true);
  });
});
