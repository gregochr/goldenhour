/** The model and window row that `MapTideStrip` and `MapPeekTideSection` are both drawn from. */

export function baseModel(overrides = {}) {
  return {
    visible: true,
    representative: 'Bamburgh Castle',
    namedCoastal: new Array(16).fill(0).map((_, i) => ({ name: `Spot${i}` })),
    dimmed: [],
    matched: [],
    dominantWant: null,
    dominantWantCount: 0,
    nextFitRow: -1,
    ...overrides,
  };
}

export const activeRow = { date: '2026-09-20', eventType: 'SUNRISE', time: '05:44', dayLabel: 'Today' };
