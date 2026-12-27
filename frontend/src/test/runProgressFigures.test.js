import { beforeEach, describe, expect, it, vi } from 'vitest';

let figures;

beforeEach(async () => {
  // A fresh module per test, so the sort and helpers it holds are built while the test runs.
  vi.resetModules();
  figures = await import('../utils/runProgressFigures.js');
});

const task = (locationName, targetDate, targetType) => ({ locationName, targetDate, targetType });

describe('groupTasks', () => {
  it('lists places by name, and each place\'s rows by date then event', () => {
    const rows = [
      task('Seaham', '2026-12-28', 'SUNSET'),
      task('Bamburgh', '2026-12-29', 'SUNRISE'),
      task('Bamburgh', '2026-12-28', 'SUNSET'),
      task('Bamburgh', '2026-12-28', 'SUNRISE'),
    ];
    const grouped = figures.groupTasks({ a: rows[0], b: rows[1], c: rows[2], d: rows[3] });

    expect(Object.keys(grouped)).toEqual(['Bamburgh', 'Seaham']);
    expect(grouped.Bamburgh).toEqual([rows[3], rows[2], rows[1]]);
  });
});

describe('progressFigures', () => {
  it('turns each count into its share of the total, and milliseconds into seconds', () => {
    const out = figures.progressFigures({
      total: 8, completed: 2, failed: 1, skipped: 1, triaged: 2, inProgress: 1, elapsedMs: 1500, durationMs: 62040,
    });
    expect(out).toMatchObject({
      total: 8, pending: 1, pctComplete: 25, pctFailed: 12.5, pctSkipped: 12.5, pctTriaged: 25, pctInProgress: 12.5,
      elapsedSec: '1.5', durationSec: '62.0',
    });
  });

  it('reads no summary as all zeroes, with no share and no duration', () => {
    expect(figures.progressFigures(null)).toMatchObject({
      total: 0, completed: 0, pending: 0, pctComplete: 0, pctFailed: 0, elapsedSec: '0.0', durationSec: null,
    });
  });
});
