import { describe, it, expect } from 'vitest';
import { chipBudget, chipCandidates } from '../utils/mapLabels.js';

/** The whole offer order: Ask picks, the selection, region bests, marked places, warned places, then the budget. */
const spot = (name, rid, rating, extra = {}) => ({ name, rid, rating, ...extra });
const names = (list) => list.map((s) => s.name);

describe('chipCandidates: the whole order', () => {
  const spots = [
    spot('low', 'A', 1), spot('topA', 'A', 5), spot('topB', 'B', 4), spot('warn', 'A', 2, { warnIn: true }),
    spot('mark', 'A', 1, { topicMarks: true }), spot('plain', 'A', 3), spot('pick2', 'A', 0, { askPick: { rank: 2 } }),
    spot('pick1', 'A', 0, { askPick: { rank: 1 } }), spot('chosen', 'A', 0, { askPick: { rank: 3, selected: true } }),
  ];

  it('orders picks first, then the selection, then bests, marked, warned and the budget', () => {
    expect(names(chipCandidates({ spots, zoom: 20, selectedName: 'low' }))).toEqual(
      ['chosen', 'pick1', 'pick2', 'low', 'topA', 'topB', 'mark', 'warn', 'plain'],
    );
  });

  it('keeps ties in the pool order, best rating first, then match, then drive', () => {
    const tied = [
      spot('z', 'A', 3, { driveMinutes: 20 }), spot('x', 'A', 3, { driveMinutes: 10 }),
      spot('m', 'A', 3, { tideTier: 'match' }), spot('n', 'A'), spot('k', 'A'),
    ];
    expect(names(chipCandidates({ spots: tied, zoom: 20 }))).toEqual(['m', 'x', 'z', 'n', 'k']);
  });

  it('offers a place once, honours the budget and ignores a selection that is not there', () => {
    const many = Array.from({ length: 60 }, (_, i) => spot(`s${i}`, 'A', 1));
    const out = chipCandidates({ spots: [...many, spot('s1', 'B', 1)], zoom: 3, selectedName: 'gone' });
    expect(out).toHaveLength(chipBudget(3));
    expect(new Set(names(out)).size).toBe(out.length);
  });

  it('adds a selection outside the view', () => {
    expect(names(chipCandidates({
      spots: [spot('a', 'A', 5), spot('b', 'A', 1)], zoom: 20, inViewNames: new Set(['a']), selectedName: 'b',
    }))).toEqual(['b', 'a']);
  });
});
