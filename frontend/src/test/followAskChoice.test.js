import { describe, it, expect, vi } from 'vitest';
import { followAskChoice } from '../hooks/useMapAsk.js';

describe('followAskChoice', () => {
  // The effect that runs it is one batch: nothing may be put off to a later tick, or an effect declared after it in
  // the same commit would be overwritten by it instead of writing last.
  it('has cleared, followed and opened the pick\'s place by the time it returns', () => {
    const calls = [];
    const row = { date: '2026-01-15', targetType: 'SUNSET' };

    followAskChoice({
      askWindow: { date: '2026-01-15', eventType: 'SUNSET', nonce: 1, callout: true, locationId: 1 },
      paneVisible: true,
      askSuperseded: false,
      askRowFound: true,
      askMayOpenPlace: true,
      askPicks: [{ rank: 1, name: 'Near' }],
      askSelectedRank: 1,
      askPlaceName: () => 'Near',
      selectedLocationName: null,
      openMapMenu: null,
      mapEvents: [{ eventType: 'SUNSET', date: '2026-01-15', row }],
      followWindowRow: vi.fn(() => { calls.push('follow'); return true; }),
      setSelectedLocationName: (name) => calls.push(`select ${name}`),
      stepPlaceRef: { current: null },
      appliedAskNonceRef: { current: null },
      tappedOverAskNonceRef: { current: null },
    });

    expect(calls).toEqual(['select null', 'follow', 'select Near']);
  });
});
