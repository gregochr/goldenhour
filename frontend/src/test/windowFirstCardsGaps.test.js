import { describe, it, expect } from 'vitest';
import { buildWindowCards } from '../utils/windowFirstCards.js';

const TODAY = '2026-08-04';

describe('the sky a stood-down card names', () => {
  it('comes from the reach-scoped verdict, not from the served window', () => {
    const days = [{
      date: TODAY,
      eventSummaries: [{
        targetType: 'SUNSET', regions: [], unregioned: [],
        window: { badges: [], verdict: 'STAND_DOWN', sky: 'CLEAR' },
      }],
    }];
    const scoped = {
      date: TODAY, targetType: 'SUNSET', displayVerdict: 'STAND_DOWN', coverageReason: 'STOOD_DOWN', sky: 'RAIN',
    };
    const lens = { limitMinutes: 45, reachMeasured: true, reachVerdicts: { 45: [scoped] } };

    const [card] = buildWindowCards(
      [{ date: TODAY, targetType: 'SUNSET' }], days, TODAY, '2026-08-05', new Set(), undefined, lens,
    );

    expect(card.blankedSky).toBe('RAIN');
  });
});
