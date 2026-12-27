import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NIGHTLY } from './schedulerFixtures.js';
import { dayData, dayFire, dayJob, dayRepeatingJob } from './schedulerDayFixtures.js';

/** The Day's jobs picture: its tooltip ids, which watchdog windows are drawn, and whose each one is. */

const OTHER = 'intraday_evaluation';
let picture;
let day;
let overlays;

beforeEach(async () => {
  // Fresh modules per test, so the tooltip id table is built while the test runs.
  vi.resetModules();
  picture = await import('../utils/schedulerDayPicture.js');
  day = await import('../utils/schedulerDay.js');
  overlays = await import('../utils/schedulerDayOverlays.js');
});

/** A solar cycle's watchdog entry for a job, opening and closing at the given instants. */
const solarWatch = (jobKey, opensAt, closesAt) => ({
  jobKey, event: 'SUNRISE', eventAt: closesAt, opensAt, closesAt, startGraceMinutes: 30, budgetMinutes: null,
  deadlineAt: null,
});

/** A deadline watchdog entry, as the evening refresh serves it. */
const deadlineWatch = (jobKey, deadlineAt) => ({
  jobKey, event: null, eventAt: null, opensAt: null, closesAt: null, startGraceMinutes: 30, budgetMinutes: 90,
  deadlineAt,
});

const fireAt = (at, overrides = {}) => dayFire({ at, startedAt: at, ...overrides });

/** Lays the served day out as the tab does. */
function layoutOf(data) {
  const rows = day.buildRows(data, []);
  const repeatingRows = overlays.buildRepeatingRows(data, []);
  return picture.pictureLayout({
    day: data, rows, repeatingRows, links: [], selectedKey: null, zoom: day.ZOOM_DAY,
    nowMs: Date.parse(data.now), isMobile: false, width: 1000,
  });
}

/** Two cycle jobs that fired at the same moment, each with a window of its own. */
function twoCycles() {
  const at = '2026-11-03T01:00:00Z';
  return dayData({
    jobs: [
      dayJob({ fires: [fireAt(at)] }),
      dayJob({ jobKey: OTHER, displayName: 'Intraday', fires: [fireAt(at)] }),
    ],
    watchdog: [
      solarWatch(NIGHTLY, '2026-11-03T02:00:00Z', '2026-11-03T03:00:00Z'),
      solarWatch(OTHER, '2026-11-03T04:00:00Z', '2026-11-03T05:00:00Z'),
    ],
  });
}

describe('the windows of a row', () => {
  it('gives each fire its own job\'s window, not another job\'s that fired at the same moment', () => {
    const layout = layoutOf(twoCycles());

    expect(layout.marks).toHaveLength(2);
    layout.marks.forEach((mark) => {
      expect(mark.allWindows.map((w) => w.jobKey)).toEqual([mark.row.jobKey]);
      expect(mark.fires[0].window.jobKey).toBe(mark.row.jobKey);
    });
  });
});

describe('which windows reach the picture', () => {
  const windowsDrawn = (watchdog, fire) => layoutOf(dayData({ jobs: [dayJob({ fires: [fireAt(fire)] })], watchdog }))
    .marks[0].windows;

  it('leaves out a window that closed before the day began', () => {
    expect(windowsDrawn([deadlineWatch(NIGHTLY, '2026-11-02T23:00:00Z')], '2026-11-02T22:00:00Z')).toEqual([]);
  });

  it('leaves out a window that opens after the day ends', () => {
    const after = solarWatch(NIGHTLY, '2026-11-04T01:00:00Z', '2026-11-04T02:00:00Z');
    expect(windowsDrawn([after], '2026-11-03T01:00:00Z')).toEqual([]);
  });

  it('keeps a window that opens exactly as the day ends', () => {
    const atEnd = solarWatch(NIGHTLY, '2026-11-04T00:00:00Z', '2026-11-04T01:00:00Z');
    expect(windowsDrawn([atEnd], '2026-11-03T01:00:00Z')).toHaveLength(1);
  });
});

describe('the repeating rows', () => {
  it('are stacked one row height apart', () => {
    const layout = layoutOf(dayData({
      jobs: [dayJob(), dayRepeatingJob(), dayRepeatingJob({ jobKey: 'b_poll', displayName: 'B poller' })],
    }));
    const [first, second] = layout.repeatingRows.map((row) => layout.rowCenters[row.jobKey]);

    expect(second - first).toBe(layout.rowHeight);
    expect(first - layout.rowHeight / 2).toBe(layout.repeatingTop);
  });
});

describe('the tooltip ids', () => {
  it('names every thing the picture can show, and no two alike', () => {
    const data = dayData({
      jobs: [
        dayJob({
          fires: [
            fireAt('2026-11-03T01:00:00Z'),
            fireAt('2026-11-03T06:00:00Z', { status: 'PAUSED', startedAt: null, completedAt: null }),
          ],
        }),
        dayRepeatingJob({ problems: [{ status: 'FAILED', at: '2026-11-03T02:00:00Z', summary: 'boom' }] }),
      ],
      watchdog: [solarWatch(NIGHTLY, '2026-11-03T02:00:00Z', '2026-11-03T03:00:00Z')],
    });
    const layout = layoutOf(data);

    expect([...picture.pictureTips(layout, true).keys()].sort()).toEqual([
      'fire:' + NIGHTLY + ':0',
      'problem:aurora_polling:0',
      'row:aurora_polling',
      'row:' + NIGHTLY,
      'watchdog-deadline:' + NIGHTLY + ':0',
      'watchdog:' + NIGHTLY + ':0',
      'wouldbe:' + NIGHTLY + ':0',
    ].sort());
  });
});
