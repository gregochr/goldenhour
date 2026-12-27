import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * The Sky Eval chart's fixed tables and the drawing rules on its edges. What breaks if these fail: a period button
 * covers the wrong span, the chart frame or its fitted scale moves, a version label runs off the left edge or two
 * labels print on top of each other, or a press on a model chip lands on the wrong selection. The module is imported
 * afresh for each test so the module constants are read by the tests that check them: imported once for the file,
 * Stryker cannot say which test reaches them.
 */

let chart;

beforeEach(async () => {
  vi.resetModules();
  chart = await import('../utils/skyEvalChart.js');
});

const DAY = 24 * 3600 * 1000;
const NOW = new Date('2026-11-02T09:26:00Z');
const START = NOW.getTime() - 60 * DAY;
const at = (days) => new Date(NOW.getTime() + days * DAY).toISOString();
const sess = (startedAt, inBandPct) => ({
  startedAt, trigger: 'SCHEDULED', version: 'abc', byModel: [{ model: 'A', inBandPct, runCount: 1 }],
});

describe('the frame and the periods', () => {
  it('draws in a 700 by 250 frame and offers 30, 60, 90 days and all time', () => {
    expect(chart.CHART).toEqual({
      width: 700, height: 250, left: 40, right: 12, top: 30, bottom: 22,
    });
    expect(chart.SKY_EVAL_RANGES).toEqual([30, 60, 90, 'all']);
  });

  it('measures a period in whole days', () => {
    expect(chart.chartWindow(NOW, 30).startMs).toBe(NOW.getTime() - 30 * DAY);
  });

  it.each([
    [[99], 90, 2],
    [[85], 85, 5],
    [[65], 60, 10],
    [[30], 20, 20],
    [[], 90, 2],
  ])('fits the scale to a lowest rate of %j, from %i in steps of %i', (pcts, bottom, step) => {
    expect(chart.accuracyScale(pcts)).toMatchObject({ bottom, step });
  });
});

describe('series', () => {
  it('leaves out a session with no readable start, and one from the future', () => {
    const sessions = [sess(undefined, 50), sess(at(3), 60), sess(at(-5), 90)];

    const [series] = chart.collectSeries(sessions, ['A'], START, NOW.getTime());

    expect(series.points.map((p) => p.pct)).toEqual([90]);
    expect(series.leadPct).toBeNull();
  });

  it('does not stretch all time back for a session with no readable start', () => {
    expect(chart.chartWindow(NOW, 'all', [sess(undefined, 50)]).startMs).toBe(NOW.getTime() - 30 * DAY);
  });

  it('counts a rating from its own date when it runs all time', () => {
    expect(chart.chartWindow(NOW, 'all', [sess(at(-100), 90)]).startMs).toBe(NOW.getTime() - 102 * DAY);
  });

  it('draws a line from the points alone when nothing came before the period', () => {
    const collected = [{ model: 'A', leadPct: null, points: [{ ms: NOW.getTime(), pct: 100 }] }];
    const window = { startMs: START, endMs: NOW.getTime() };
    const scale = chart.accuracyScale([100]);

    const [series] = chart.plotSeries(collected, [], window, scale);

    expect(series.polyline).toBe(`${series.points[0].x},${series.points[0].y}`);
  });
});

describe('version labels', () => {
  const version = (days, sha, message) => ({
    sha, shortSha: sha, committedAt: at(days), message,
  });
  const markers = (...versions) => chart.versionMarkers(versions, START, NOW.getTime());

  it('leaves a missing message out of the detail', () => {
    expect(markers(version(-10, 'abcd'))[0].detail).toBe('abcd · Fri 23 Oct');
  });

  it('keeps a label over its own mark near the left edge', () => {
    const [marker] = markers(version(-60, 'abcd'));

    expect(marker.labelX).toBe(marker.x);
  });

  it('puts two labels that just fit on one row, and a crowded one on the row below', () => {
    // A window of 648ms is one unit to a millisecond, so the first and last marks are exactly a label apart.
    const made = chart.versionMarkers([100, 127, 128].map((ms) => ({
      sha: `v${ms}`, committedAt: new Date(ms).toISOString(), message: 'm',
    })), 0, 648);

    expect(made.map((m) => [m.labelX, m.labelY])).toEqual([[140, 12], [167, 1], [168, 12]]);
  });
});

describe('which models are in use', () => {
  it('lists each once and skips a lane with no model', () => {
    expect(chart.inUseModels([{ model: 'A' }, { model: null }, { model: 'A' }])).toEqual(['A']);
  });

  it('ignores a model that has no ratings when a chip is pressed', () => {
    expect(chart.toggleModel({ kind: 'inUse' }, 'B', ['A', 'B'], ['A', 'Z'])).toEqual({ kind: 'all' });
    expect(chart.toggleModel({ kind: 'custom', models: ['A', 'B'] }, 'B', ['A', 'B', 'C'], ['A', 'Z']))
      .toEqual({ kind: 'inUse' });
  });
});
