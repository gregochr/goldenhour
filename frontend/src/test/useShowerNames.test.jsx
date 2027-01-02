import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const briefingState = { briefing: null };
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({
  useWindowFirstBriefing: () => briefingState,
}));

const { useShowerNames } = await import('../components/map/useShowerNames.js');

function namesFor(briefing) {
  briefingState.briefing = briefing;
  return [...renderHook(() => useShowerNames()).result.current];
}

describe('useShowerNames', () => {
  it('maps a named shower to its night', () => {
    expect(namesFor({ hotTopics: [{ type: 'METEOR', date: '2027-01-03', showerName: 'Quadrantids' }] }))
      .toEqual([['2027-01-03', 'Quadrantids']]);
  });

  it('leaves out a shower served without a name', () => {
    expect(namesFor({ hotTopics: [{ type: 'METEOR', date: '2027-01-03' }] })).toEqual([]);
  });

  it('leaves out another topic type, even one carrying a name', () => {
    expect(namesFor({ hotTopics: [{ type: 'NLC', date: '2027-01-03', showerName: 'Quadrantids' }] })).toEqual([]);
  });

  it('is empty with no briefing, and with a briefing that has no topics', () => {
    expect(namesFor(null)).toEqual([]);
    expect(namesFor({})).toEqual([]);
  });
});
