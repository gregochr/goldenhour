/**
 * The geometry of "How it's changed" (forecast-moved-plan §4): time runs left to right in proportion, steps break at gaps,
 * points that would touch are nudged apart, and a past window carries its event and the reader's rating.
 */
import { describe, it, expect } from 'vitest';
import { graphLayout, nudge, ROW_GAP } from '../utils/movedGraph.js';

const rated = (at, stars) => ({ at, state: 'RATED', stars });
const gap = (at, state = 'STOOD_DOWN') => ({ at, state, stars: null });
const layout = (points, over = {}) => graphLayout({
  points, width: 400, scale: 1, ...over,
});

describe('where points fall', () => {
  const points = [
    rated('2026-06-11T12:00:00Z', 4), rated('2026-06-12T12:00:00Z', 4), rated('2026-06-14T12:00:00Z', 3),
  ];

  it('spaces them by real time: two days apart is twice one', () => {
    const { dots } = layout(points);
    expect((dots[2].x - dots[1].x) / (dots[1].x - dots[0].x)).toBeCloseTo(2, 5);
  });

  it('puts five stars at the top, a row apart', () => {
    const { dots, rows } = layout(points);
    expect(rows.map((r) => r.stars)).toEqual([5, 4, 3, 2, 1]);
    expect(rows[1].y - rows[0].y).toBe(ROW_GAP);
    expect(dots[2].y - dots[0].y).toBe(ROW_GAP);
  });

  it('labels the last point "now" and draws it larger', () => {
    const { dots } = layout(points);
    expect(dots.map((d) => d.now)).toEqual([false, false, true]);
    expect(dots.map((d) => d.r)).toEqual([4, 4, 6]);
  });

  it('labels the weekday under each UK midnight', () => {
    expect(layout(points).dayLabels.map((d) => d.label)).toEqual(['Fri', 'Sat', 'Sun']);
  });

  it('scales the rows and the dots with the text', () => {
    const big = layout(points, { scale: 2 });
    expect(big.rows[1].y - big.rows[0].y).toBe(2 * ROW_GAP);
    expect(big.dots[2].r).toBe(12);
    expect(big.dayLabels.length).toBeGreaterThan(0);
  });

  it('drops a weekday label that would sit on the one before', () => {
    const squeezed = layout(points, { width: 90 });
    for (let i = 1; i < squeezed.dayLabels.length; i += 1) {
      expect(squeezed.dayLabels[i].x - squeezed.dayLabels[i - 1].x).toBeGreaterThanOrEqual(30);
    }
    expect(squeezed.dayLabels.length).toBeLessThan(squeezed.days.length);
  });
});

describe('steps and gaps', () => {
  const points = [
    rated('2026-06-11T12:00:00Z', 4), gap('2026-06-12T12:00:00Z', 'NOT_RATED'), rated('2026-06-13T12:00:00Z', 4),
    rated('2026-06-14T12:00:00Z', 1),
  ];

  it('never draws a step across a gap', () => {
    const { steps, dots } = layout(points);
    expect(steps).toEqual([`M ${dots[2].x} ${dots[2].y} H ${dots[3].x} V ${dots[3].y}`]);
  });

  it('puts a gap on its own lane under one star', () => {
    const { dots, rows } = layout(points);
    expect(dots[1].y).toBeGreaterThan(rows[4].y);
  });

  it('is shorter when there is no gap', () => {
    expect(layout(points.filter((p) => p.state === 'RATED')).height).toBeLessThan(layout(points).height);
  });
});

describe('crowded points', () => {
  it('are nudged apart in order, inside the plot', () => {
    const at = (m) => `2026-06-14T12:0${m}:00Z`;
    const { dots, right } = layout([
      rated('2026-06-11T12:00:00Z', 2), rated(at(0), 3), rated(at(1), 4), rated(at(2), 5),
    ]);
    for (let i = 1; i < dots.length; i += 1) {
      expect(dots[i].x - dots[i - 1].x).toBeGreaterThanOrEqual(dots[i].r + dots[i - 1].r);
    }
    expect(dots.at(-1).x).toBeLessThanOrEqual(right);
  });

  it('nudge keeps spaced points where they are', () => {
    expect(nudge([0, 50, 100], [4, 4, 6], 1, 100)).toEqual([0, 50, 100]);
  });
});

describe('more points than fit at full size', () => {
  const twelve = Array.from({ length: 12 }, (_, i) => rated(`2026-06-11T${String(i + 1).padStart(2, '0')}:00:00Z`, 3));
  const narrow = { width: 264, scale: 2 };
  const apart = (dots) => dots.slice(1).map((d, i) => d.x - dots[i].x - d.r - dots[i].r);

  it('are all drawn smaller, in order, between the row labels and the right edge', () => {
    const { dots, left, right } = layout(twelve, narrow);
    expect(dots[0].x).toBeGreaterThanOrEqual(left - 1e-9);
    expect(dots.at(-1).x).toBeLessThanOrEqual(right);
    expect(Math.min(...apart(dots))).toBeGreaterThan(0);
    expect(dots[0].r).toBeLessThan(8);
    expect(dots.at(-1).r / dots[0].r).toBeCloseTo(1.5, 5);
  });

  it('keep their size where they fit', () => {
    expect(layout(twelve, { width: 400, scale: 1 }).dots.map((d) => d.r)).toEqual([...Array(11).fill(4), 6]);
  });

  it('shrink with the reader\'s marker on a past window, which stays clear', () => {
    const past = layout(twelve, {
      ...narrow, past: true, eventAt: '2026-06-11T13:00:00Z', mine: 3,
    });
    const last = past.dots.at(-1);
    expect(past.dots[0].x).toBeGreaterThanOrEqual(past.left - 1e-9);
    expect(Math.min(...apart(past.dots))).toBeGreaterThan(0);
    expect(past.mine.r).toBeLessThan(10);
    expect(past.mine.x - last.x).toBeGreaterThan(past.mine.r + last.r);
  });

  it('leaves the marker its size where everything fits', () => {
    const past = layout(twelve.slice(0, 2), { past: true, eventAt: '2026-06-11T13:00:00Z', mine: 3 });
    expect(past.mine.r).toBe(5);
  });
});

describe('a past window', () => {
  const points = [rated('2026-06-12T12:00:00Z', 4), rated('2026-06-13T20:00:00Z', 3)];
  const eventAt = '2026-06-14T03:40:00Z';

  it('keeps a forecast made just before the event clear of the reader\'s marker', () => {
    const late = layout([rated('2026-06-12T12:00:00Z', 4), rated('2026-06-14T03:30:00Z', 4)], { past: true, eventAt, mine: 4 });
    const last = late.dots.at(-1);

    expect(late.mine.y).toBe(last.y);
    expect(late.mine.x - last.x).toBeGreaterThanOrEqual(last.r + 5);
    expect(late.mine.x).toBe(late.eventX);
  });

  it('draws the event after the last forecast, the reader\'s rating on it, and no "now"', () => {
    const past = layout(points, { past: true, eventAt, mine: 4 });
    expect(past.eventX).toBeGreaterThan(past.dots[1].x);
    expect(past.mine).toEqual({ x: past.eventX, y: past.rows[1].y, r: 5 });
    expect(past.dots.some((d) => d.now)).toBe(false);
  });

  it('draws no diamond without a rating, and nothing of the kind on a live window', () => {
    expect(layout(points, { past: true, eventAt }).mine).toBeNull();
    const live = layout(points);
    expect(live.eventX).toBeNull();
    expect(live.mine).toBeNull();
  });
});
