import { describe, it, expect } from 'vitest';
import {
  CHART, DEFAULT_SKY_EVAL_RANGE, LABEL_WIDTH, SKY_EVAL_RANGES, accuracyScale, chartModels, chartWindow, chartX, chartY,
  collectSeries, drawnPcts, emptyMessage, inUseModels, plotSeries, pointTitle, quickInUseModels, shownModels, skyEvalRangeOptions, timeTicks,
  toggleModel, versionHits, versionMarkers,
} from '../utils/skyEvalChart.js';

const DAY = 24 * 3600 * 1000;
const NOW = new Date('2026-11-02T09:26:00Z');
const at = (ms) => new Date(ms).toISOString();
const daysAgo = (n) => at(NOW.getTime() - n * DAY);
const sess = (startedAt, rates, extra = {}) => ({
  startedAt,
  trigger: 'SCHEDULED',
  version: 'abc',
  byModel: Object.entries(rates).map(([model, inBandPct]) => ({ model, inBandPct, runCount: 1 })),
  ...extra,
});

describe('the periods', () => {
  it('offers 30, 60, 90 days and all time, and opens on 60', () => {
    expect(SKY_EVAL_RANGES).toEqual([30, 60, 90, 'all']);
    expect(DEFAULT_SKY_EVAL_RANGE).toBe(60);
  });

  it('labels the buttons long, or short with the long accessible name', () => {
    expect(skyEvalRangeOptions(false)).toEqual([
      { value: '30', label: '30 days', ariaLabel: '30 days' },
      { value: '60', label: '60 days', ariaLabel: '60 days' },
      { value: '90', label: '90 days', ariaLabel: '90 days' },
      { value: 'all', label: 'All time', ariaLabel: 'All time' },
    ]);
    expect(skyEvalRangeOptions(true).map((o) => [o.label, o.ariaLabel])).toEqual([
      ['30d', '30 days'], ['60d', '60 days'], ['90d', '90 days'], ['All', 'All time'],
    ]);
  });
});

describe('chartWindow', () => {
  it.each([30, 60, 90])('covers %i days ending now', (days) => {
    const { startMs, endMs } = chartWindow(NOW, days);
    expect(endMs).toBe(NOW.getTime());
    expect(endMs - startMs).toBe(days * DAY);
  });

  it('runs all time from two days before the earliest rating', () => {
    const { startMs } = chartWindow(NOW, 'all', [sess(daysAgo(200), { A: 90 }), sess(daysAgo(10), { A: 95 })]);
    expect(startMs).toBe(NOW.getTime() - 202 * DAY);
  });

  it('never spans less than 30 days for all time, and ignores sessions with no rate or in the future', () => {
    const sessions = [
      sess(daysAgo(5), { A: 90 }),
      sess(daysAgo(300), { A: null }),
      sess(daysAgo(-300), { A: 90 }),
      { startedAt: daysAgo(100) },
    ];
    expect(chartWindow(NOW, 'all', sessions).startMs).toBe(NOW.getTime() - 30 * DAY);
    expect(chartWindow(NOW, 'all', []).startMs).toBe(NOW.getTime() - 30 * DAY);
    expect(chartWindow(NOW, 'all').startMs).toBe(NOW.getTime() - 30 * DAY);
  });
});

describe('the fitted scale', () => {
  it.each([
    [[100], 90, 2], [[91.2], 90, 2], [[90], 90, 2], [[89.9], 85, 5], [[82], 80, 5], [[79], 70, 10], [[50], 50, 10],
    [[40], 40, 20], [[0], 0, 20], [[99, 82, 95], 80, 5],
  ])('fits %j with a floor of %i in steps of %i', (pcts, bottom, step) => {
    const scale = accuracyScale(pcts);
    expect([scale.bottom, scale.step]).toEqual([bottom, step]);
    expect(scale.ticks[0]).toBe(bottom);
    expect(scale.ticks[scale.ticks.length - 1]).toBe(100);
    pcts.forEach((p) => expect(p).toBeGreaterThanOrEqual(scale.bottom));
  });

  it('runs 90 to 100 with nothing to draw', () => {
    expect(accuracyScale([])).toEqual({ bottom: 90, step: 2, ticks: [90, 92, 94, 96, 98, 100] });
  });

  it('puts 100 at the top of the plot and the floor at the bottom', () => {
    const scale = accuracyScale([82]);
    expect(chartY(100, scale)).toBe(CHART.top);
    expect(chartY(80, scale)).toBe(CHART.height - CHART.bottom);
    expect(chartY(90, scale)).toBeCloseTo((CHART.top + CHART.height - CHART.bottom) / 2, 10);
  });
});

describe('the time axis', () => {
  const { startMs, endMs } = chartWindow(NOW, 60);

  it('maps the window edges to the plot edges', () => {
    expect(chartX(startMs, startMs, endMs)).toBe(CHART.left);
    expect(chartX(endMs, startMs, endMs)).toBe(CHART.width - CHART.right);
  });

  it('places six ticks, anchored start, middle and end', () => {
    const ticks = timeTicks(startMs, endMs);
    expect(ticks.map((t) => t.anchor)).toEqual(['start', 'middle', 'middle', 'middle', 'middle', 'end']);
    expect(ticks[5].label).toBe('2 Nov');
  });
});

describe('series and lead-in', () => {
  const startMs = Date.parse('2026-10-01T00:00:00Z');
  const endMs = startMs + 10 * DAY;
  const time = { startMs, endMs };
  const s = (offsetDays, pct) => sess(at(startMs + offsetDays * DAY), { A: pct });

  it('interpolates the left edge between the earlier rating and the first one inside', () => {
    const [line] = collectSeries([s(-6, 80), s(2, 96)], ['A'], startMs, endMs);
    // 6 of the 8 days from 80 to 96.
    expect(line.leadPct).toBeCloseTo(92, 10);
    expect(line.points.map((p) => p.pct)).toEqual([96]);
  });

  it('skips an earlier session with no rate, using the one before it', () => {
    const [line] = collectSeries([s(-6, 80), s(-1, null), s(2, 96)], ['A'], startMs, endMs);
    expect(line.leadPct).toBeCloseTo(92, 10);
  });

  it('has no lead-in with no earlier rating, or with a point exactly on the edge', () => {
    expect(collectSeries([s(2, 96)], ['A'], startMs, endMs)[0].leadPct).toBeNull();
    expect(collectSeries([s(-3, 80), s(0, 96)], ['A'], startMs, endMs)[0].leadPct).toBeNull();
  });

  it('draws nothing for a model with no point in range, however much came before', () => {
    expect(collectSeries([s(-3, 80)], ['A'], startMs, endMs)).toEqual([]);
  });

  it('keeps sessions exactly on either edge, drops later ones and unreadable starts', () => {
    const [line] = collectSeries(
      [s(0, 72), s(10, 73), s(11, 74), { ...s(1, 70), startedAt: null }, { startedAt: at(startMs + DAY) }],
      ['A'], startMs, endMs,
    );
    expect(line.points.map((p) => p.pct)).toEqual([72, 73]);
  });

  it('fits the lead-in value into the scale values', () => {
    const collected = collectSeries([s(-2, 60), s(2, 96)], ['A'], startMs, endMs);
    expect(drawnPcts(collected)).toEqual([78, 96]);
  });

  it('starts the polyline at the plot edge, with no circle there, and draws production last', () => {
    const sessions = [s(-6, 80), sess(at(startMs + 2 * DAY), { A: 96, B: 90 })];
    const collected = collectSeries(sessions, ['A', 'B'], startMs, endMs);
    const scale = accuracyScale(drawnPcts(collected));
    const series = plotSeries(collected, ['A'], time, scale);
    expect(series.map((x) => [x.model, x.production])).toEqual([['B', false], ['A', true]]);
    const line = series[1];
    expect(line.polyline).toBe(
      `${CHART.left},${chartY(92, scale)} ${chartX(startMs + 2 * DAY, startMs, endMs)},${chartY(96, scale)}`,
    );
    expect(line.points).toHaveLength(1);
  });

  it('keeps every value on or above the plot floor', () => {
    const collected = collectSeries([s(-6, 3), s(2, 96), s(3, 41)], ['A'], startMs, endMs);
    const scale = accuracyScale(drawnPcts(collected));
    const [line] = plotSeries(collected, [], time, scale);
    line.points.forEach((p) => expect(p.y).toBeLessThanOrEqual(CHART.height - CHART.bottom));
    expect(chartY(collected[0].leadPct, scale)).toBeLessThanOrEqual(CHART.height - CHART.bottom);
  });
});

describe('version markers', () => {
  const { startMs, endMs } = chartWindow(NOW, 60);
  const version = (sha, ms) => ({ sha, shortSha: sha, message: 'm', committedAt: at(ms) });

  it('keeps versions inside the window, edges included, oldest first', () => {
    const markers = versionMarkers([
      version('cccc', endMs),
      version('aaaa', startMs - 1000),
      version('bbbb', startMs),
      version('dddd', endMs + 1000),
      { sha: 'eeee', committedAt: null },
    ], startMs, endMs);
    expect(markers.map((m) => m.sha)).toEqual(['bbbb', 'cccc']);
  });

  it('labels from the short id, falling back to the full sha, and names itself without a null message', () => {
    const [a, b] = versionMarkers([
      { sha: 'abcd1234', shortSha: 'zzzz999', message: 'Why', committedAt: '2026-10-24T09:00:00Z' },
      { sha: 'beef5678', shortSha: null, message: null, committedAt: '2026-10-30T09:00:00Z' },
    ], startMs, endMs);
    expect([a.label, b.label]).toEqual(['zzzz', 'beef']);
    expect(a.detail).toBe('zzzz999 · Sat 24 Oct · Why');
    expect(a.ariaLabel).toBe('Version zzzz999, Sat 24 Oct, Why');
    expect(b.ariaLabel).toBe('Version beef5678, Fri 30 Oct');
  });

  it('puts two close labels on two rows and drops a third, keeping all three lines', () => {
    const markers = versionMarkers(
      [1, 2, 3].map((d) => version(`v${d}`, endMs - (10 + d * 0.5) * DAY)), startMs, endMs,
    );
    expect(markers).toHaveLength(3);
    // Newest (v1) takes the lower row, the next the upper, the oldest has no room.
    expect(markers.map((m) => [m.sha, m.labelX != null, m.labelY])).toEqual([
      ['v3', false, CHART.top - 18], ['v2', true, CHART.top - 29], ['v1', true, CHART.top - 18],
    ]);
  });

  it('never puts two labels in one row nearer than a label width, at their own x', () => {
    const markers = versionMarkers(
      Array.from({ length: 40 }, (_, i) => version(`v${i}`, startMs + i * 0.6 * DAY)), startMs, endMs,
    );
    expect(markers).toHaveLength(40);
    const labelled = markers.filter((m) => m.labelX != null);
    expect(labelled.length).toBeLessThan(40);
    labelled.forEach((m) => {
      expect(m.labelX).toBe(Math.max(m.x, LABEL_WIDTH / 2));
      labelled.filter((o) => o !== m && o.labelY === m.labelY)
        .forEach((o) => expect(Math.abs(o.labelX - m.labelX)).toBeGreaterThanOrEqual(LABEL_WIDTH));
    });
  });

  it('keeps a label at the right edge inside the viewBox', () => {
    const [m] = versionMarkers([version('edge', endMs)], startMs, endMs);
    expect(m.x).toBe(CHART.width - CHART.right);
    expect(m.labelX).toBe(CHART.width - LABEL_WIDTH / 2);
  });

  it('gives each line a target halfway to its neighbours, at most 24 a side', () => {
    expect(versionHits([{ x: 100 }, { x: 110 }, { x: 300 }])).toEqual([
      { x: 76, width: 29 }, { x: 105, width: 29 }, { x: 276, width: 48 },
    ]);
  });
});

describe('which models are shown', () => {
  const models = [{ model: 'SONNET_55' }, { model: 'OPUS' }, { model: 'HAIKU' }, { model: 'SONNET' }];
  const sessions = [
    sess(daysAgo(1), { SONNET_55: 99, HAIKU: 90, OPUS: null }),
    sess(daysAgo(200), { OPUS: 97 }),
    { startedAt: daysAgo(2) },
  ];
  const available = chartModels(sessions, models);
  const inUse = inUseModels([{ model: 'SONNET_55' }, { model: 'HAIKU' }, { model: 'HAIKU' }, { model: null }]);

  it('has one chip per model with any rating, in served order', () => {
    expect(available).toEqual(['SONNET_55', 'OPUS', 'HAIKU']);
  });

  it('reads the models in use from the lanes, without repeats', () => {
    expect(inUse).toEqual(['SONNET_55', 'HAIKU']);
  });

  it('resolves all, in use and a custom set', () => {
    // A model that gains its first rating later is shown under All without any press.
    expect(shownModels({ kind: 'all' }, [...available, 'SONNET'], inUse)).toContain('SONNET');
    expect(shownModels({ kind: 'all' }, available, inUse)).toEqual(available);
    expect(shownModels({ kind: 'inUse' }, available, inUse)).toEqual(inUse);
    expect(shownModels({ kind: 'custom', models: ['HAIKU', 'OPUS', 'GONE'] }, available, inUse))
      .toEqual(['OPUS', 'HAIKU']);
  });

  it('stores in use or all when a toggle lands on that set', () => {
    expect(toggleModel({ kind: 'all' }, 'OPUS', available, inUse)).toEqual({ kind: 'inUse' });
    expect(toggleModel({ kind: 'inUse' }, 'OPUS', available, inUse)).toEqual({ kind: 'all' });
    expect(toggleModel({ kind: 'all' }, 'HAIKU', available, inUse)).toEqual({ kind: 'custom', models: ['SONNET_55', 'OPUS'] });
    expect(toggleModel({ kind: 'custom', models: ['HAIKU'] }, 'HAIKU', available, inUse)).toEqual({ kind: 'custom', models: [] });
  });

  it('lets all win when in use is the same set', () => {
    expect(toggleModel({ kind: 'custom', models: ['HAIKU'] }, 'SONNET_55', ['SONNET_55', 'HAIKU'], inUse))
      .toEqual({ kind: 'all' });
  });

  it('never calls an empty set in use', () => {
    expect(toggleModel({ kind: 'custom', models: ['OPUS'] }, 'OPUS', ['OPUS', 'HAIKU'], []))
      .toEqual({ kind: 'custom', models: [] });
  });
});

describe('the "In use" quick choice', () => {
  const lane = (model, previousModel) => ({ model, previousModel });
  const available = ['SONNET_55', 'HAIKU', 'HAIKU_55_T'];

  it('lists production first, then the model each lane replaced', () => {
    const lanes = [lane('HAIKU_55_T', 'SONNET_55'), lane('HAIKU_55_T', 'HAIKU')];
    expect(quickInUseModels(lanes, available)).toEqual(['HAIKU_55_T', 'SONNET_55', 'HAIKU']);
  });

  it('does not repeat a replaced model that production still runs on the other lane', () => {
    const lanes = [lane('SONNET_55', 'HAIKU'), lane('HAIKU', null)];
    expect(quickInUseModels(lanes, available)).toEqual(['SONNET_55', 'HAIKU']);
  });

  it('drops a replaced model with no ratings, but keeps a production model with none', () => {
    const lanes = [lane('SONNET', 'OPUS'), lane('HAIKU', 'SONNET_55')];
    expect(quickInUseModels(lanes, available)).toEqual(['SONNET', 'HAIKU', 'SONNET_55']);
  });

  it('is what production runs when nothing replaced is known', () => {
    const lanes = [lane('SONNET_55', null), lane('HAIKU', undefined)];
    expect(quickInUseModels(lanes, available)).toEqual(['SONNET_55', 'HAIKU']);
  });
});

describe('the empty sentence', () => {
  const msg = (kind, shown, range, inRange) => emptyMessage({ selection: { kind }, shown, range, inRange });

  it('says no models are chosen first', () => {
    expect(msg('custom', [], 60, [])).toBe('No models chosen.');
  });

  it('says there is nothing at all in the period', () => {
    expect(msg('all', ['OPUS'], 30, [])).toBe('No ratings in the last 30 days.');
    expect(msg('all', [], 'all', [])).toBe('No ratings yet.');
  });

  it('names chosen models with nothing in the period, in both forms', () => {
    expect(msg('custom', ['OPUS', 'HAIKU'], 60, ['HAIKU'])).toBe('No ratings for Opus in the last 60 days.');
    expect(msg('inUse', ['OPUS'], 'all', ['HAIKU'])).toBe('No ratings for Opus yet.');
    expect(msg('custom', ['OPUS', 'SONNET_55', 'HAIKU'], 90, ['X']))
      .toBe('No ratings for Opus, Sonnet 5.5 and Haiku 4.5 in the last 90 days.');
    expect(msg('custom', ['OPUS', 'HAIKU'], 90, ['X'])).toBe('No ratings for Opus and Haiku 4.5 in the last 90 days.');
  });

  it('is silent under All, and when everything chosen is drawn', () => {
    expect(msg('all', ['OPUS', 'HAIKU'], 60, ['HAIKU'])).toBeNull();
    expect(msg('custom', ['HAIKU'], 60, ['HAIKU'])).toBeNull();
  });
});

describe('point tooltips', () => {
  it('names model, rate, date, trigger, runs and version', () => {
    const p = { pct: 99.4, trigger: 'MANUAL', runCount: 2, startedAt: '2026-11-02T08:00:00Z', version: 'a91b0e2aaaa' };
    expect(pointTitle('SONNET_55', p)).toBe('Sonnet 5.5 · 99.4%\nMon 2 Nov · manual · 2 runs\nversion a91b0e2');
    expect(pointTitle('HAIKU', { ...p, trigger: 'SCHEDULED', runCount: 1, version: null }))
      .toBe('Haiku 4.5 · 99.4%\nMon 2 Nov · weekly\nversion unknown version');
  });
});
