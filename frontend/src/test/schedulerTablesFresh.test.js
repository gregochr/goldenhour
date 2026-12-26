import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The scheduler's labels, styles, group lists and date formats are module constants, so every test here loads the
 * modules fresh: a table is only proved by a run that reads it after loading.
 */

let day;
let view;
let edit;
let solar;
let query;
let ramp;

beforeEach(async () => {
  vi.resetModules();
  day = await import('../utils/schedulerDay.js');
  view = await import('../utils/schedulerView.js');
  edit = await import('../utils/schedulerEdit.js');
  solar = await import('../utils/schedulerSolar.js');
  query = await import('../utils/schedulerQuery.js');
  ramp = await import('../utils/scoreRamp.js');
});

const style = (label, tone, fill, stroke, hollow) => ({ label, tone, fill, stroke, hollow });

describe('the day picture', () => {
  it('gives each fire status its mark', () => {
    const statuses = ['SUCCEEDED', 'PARTIAL', 'FAILED', 'SKIPPED', 'RUNNING', 'MISSED', 'SCHEDULED'];
    expect(statuses.map(day.fireStatusStyle)).toEqual([
      style('OK', 'go', 'fill-ok', 'stroke-ok', false),
      style('Partial', 'amber', 'fill-caution', 'stroke-caution', false),
      style('Failed', 'danger', 'fill-danger', 'stroke-danger', false),
      style('Skipped', 'off', 'fill-ink-4', 'stroke-ink-4', false),
      style('Running', 'tide', 'fill-tide', 'stroke-tide', false),
      style('Missed', 'danger', 'fill-transparent', 'stroke-danger', true),
      style('To run', 'off', 'fill-transparent', 'stroke-ink-3', true),
    ]);
  });

  it('colours each schedule type, and anything else neutrally', () => {
    expect(day.kindStyle('SOLAR_OFFSET')).toEqual({
      fill: 'fill-scheduler-sun', stroke: 'stroke-scheduler-sun', swatch: 'bg-scheduler-sun',
    });
    expect(day.kindStyle('CRON')).toEqual({ fill: 'fill-tide', stroke: 'stroke-tide', swatch: 'bg-tide' });
    expect(day.kindStyle('FIXED_DELAY')).toEqual({ fill: 'fill-ink-3', stroke: 'stroke-ink-3', swatch: 'bg-ink-3' });
  });

  it('gives a phone the taller row', () => {
    expect([day.rowHeightFor(true), day.rowHeightFor(false)]).toEqual([44, 24]);
  });

  it('calls only a scheduled fire a future one', () => {
    expect(day.isFuture({ status: 'SCHEDULED' })).toBe(true);
    expect(day.isFuture({ status: 'RUNNING' })).toBe(false);
  });

  it('draws a running fire of today up to now', () => {
    const axis = { startMs: 0, endMs: 100_000 };
    const fire = { status: 'RUNNING', startedAt: '1970-01-01T00:00:10Z', completedAt: null };
    expect(day.fireWidthPx(fire, axis, 1000, { nowMs: 60_000, isToday: true })).toBe(500);
  });

  it('reads the London clock, in summer and in winter', () => {
    expect(day.ukWallInstant('2026-07-01', 12)).toBe(Date.UTC(2026, 6, 1, 11));
    expect(day.ukWallInstant('2026-01-01', 12)).toBe(Date.UTC(2026, 0, 1, 12));
  });

  it('names a day by its weekday, day and month', () => {
    expect(day.dayDateLabel('2026-12-04')).toBe('Fri 4 Dec');
  });

  it('lists the failed, partial and missed fires as needing a look', () => {
    const fires = ['SUCCEEDED', 'FAILED', 'PARTIAL', 'MISSED', 'SKIPPED'].map((status) => ({ status, at: status }));
    const result = day.needsALook({ jobs: [{ kind: 'SCHEDULED', jobKey: 'j', fires }] });
    expect(result.items.map((row) => row.status).sort()).toEqual(['FAILED', 'MISSED', 'PARTIAL']);
  });

  it('adds a row for a paused job the day does not list, and for no other job', () => {
    const jobs = [
      { jobKey: 'paused', displayName: 'Paused', status: 'PAUSED', scheduleType: 'CRON' },
      { jobKey: 'active', displayName: 'Active', status: 'ACTIVE', scheduleType: 'CRON' },
    ];
    expect(day.buildRows({ jobs: [] }, jobs).map((row) => row.jobKey)).toEqual(['paused']);
  });
});

describe('the job list', () => {
  const job = (displayName, scheduleType) => ({ displayName, scheduleType, status: 'PAUSED' });

  it('groups jobs by schedule type, with a last group for an unknown type', () => {
    const jobs = [job('d', 'MOON'), job('c', 'FIXED_DELAY'), job('b', 'CRON'), job('a', 'SOLAR_OFFSET')];
    const groups = view.groupJobs(jobs);
    expect(groups.map(({ type, label, subtitle }) => [type, label, subtitle])).toEqual([
      ['SOLAR_OFFSET', 'Sun-relative', 'fires a set time before sunrise or sunset'],
      ['CRON', 'Cron', 'fixed clock times'],
      ['FIXED_DELAY', 'Fixed delay', 'repeats every few minutes, all day'],
      ['OTHER', 'Other', 'schedule type not recognised'],
    ]);
    expect(view.JOB_GROUPS).toHaveLength(3);
  });

  it('sorts a group by the next run time', () => {
    const at = (name, nextFireTime) => ({
      displayName: name, scheduleType: 'CRON', status: 'ACTIVE', nextFireTime,
    });
    const [group] = view.groupJobs([at('a', '2026-12-02T00:00:00Z'), at('b', '2026-12-01T00:00:00Z')]);
    expect(group.jobs.map((j) => j.displayName)).toEqual(['b', 'a']);
  });

  it('words each job status', () => {
    expect(['ACTIVE', 'PAUSED', 'DISABLED_BY_CONFIG'].map(view.jobStatusView)).toEqual([
      { label: 'Active', tone: 'go' },
      { label: 'Paused', tone: 'amber' },
      { label: 'Off in config', tone: 'off' },
    ]);
  });

  it('words each fire status', () => {
    expect(['SUCCEEDED', 'PARTIAL', 'FAILED', 'SKIPPED', 'RUNNING'].map(view.fireStatusView)).toEqual([
      { label: 'OK', tone: 'go' },
      { label: 'Partial', tone: 'amber' },
      { label: 'Failed', tone: 'danger' },
      { label: 'Skipped', tone: 'off' },
      { label: 'Running', tone: 'tide', halo: true },
    ]);
  });

  it.each(['SOLAR_OFFSET', 'CRON', 'FIXED_DELAY'])('filters to the %s jobs only', (type) => {
    const jobs = ['SOLAR_OFFSET', 'CRON', 'FIXED_DELAY'].map((t) => job(t, t));
    const kept = jobs.filter((j) => view.jobMatchesFilters(j, { type }));
    expect(kept.map((j) => j.scheduleType)).toEqual([type]);
  });

  it('keeps every job when no type is chosen', () => {
    expect(view.jobMatchesFilters(job('a', 'CRON'), { type: 'all' })).toBe(true);
  });

  it('writes the next run as a London clock, with the weekday and then the date as it gets further off', () => {
    const now = new Date('2026-12-01T09:00:00Z');
    expect(view.formatNextFire('2026-12-01T18:05:00Z', now)).toBe('18:05');
    expect(view.formatNextFire('2026-12-04T18:05:00Z', now)).toBe('Fri 18:05');
    expect(view.formatNextFire('2026-12-20T18:05:00Z', now)).toBe('Sun 20 Dec 18:05');
  });

  it('writes the full day of the week in a weekly schedule', () => {
    expect(view.describeCron('0 0 6 * * MON')).toContain('Monday');
  });

  it('asks for an API key only for the warnings switch', () => {
    expect(view.configRequirementSuffix('photocast.warnings.enabled')).toBe(' and an API key');
    expect(view.configRequirementSuffix('photocast.other.enabled')).toBe('');
  });
});

describe('the schedule editor', () => {
  it('offers the seven days and their short names', () => {
    expect(edit.DAY_CODES).toEqual(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
    expect(edit.DAY_LABELS).toEqual({
      MON: 'Mon', TUE: 'Tue', WED: 'Wed', THU: 'Thu', FRI: 'Fri', SAT: 'Sat', SUN: 'Sun',
    });
    expect(edit.SLIDER_BOUNDS).toEqual({ min: 30, max: 480, step: 5 });
  });

  it('offers these delays', () => {
    expect(edit.DELAY_PRESETS).toEqual([
      { ms: 60_000, label: '1 min' },
      { ms: 300_000, label: '5 min' },
      { ms: 600_000, label: '10 min' },
      { ms: 1_800_000, label: '30 min' },
      { ms: 3_600_000, label: '1 hour' },
    ]);
  });

  it('turns a UTC cron into padded London times', () => {
    const job = { cronExpression: '0 5 17,5 * * *', timeZone: 'UTC' };
    expect(edit.cronEditorModel(job, new Date('2026-07-01T00:00:00Z'))).toEqual({
      times: ['06:05', '18:05'], days: null,
    });
  });

  it('takes a time of one or two hour digits and two minute digits', () => {
    expect(edit.parseTimesInput('6:15, 18:30')).toEqual({ ok: true, times: ['06:15', '18:30'] });
  });

  it.each(['x6:15', '6:15x', '123:15', '6:5', '6:xx', 'xx:15'])('refuses "%s"', (text) => {
    expect(edit.parseTimesInput(text).ok).toBe(false);
  });
});

describe('the solar offset and the cycle jobs', () => {
  it('names the cycle jobs', () => {
    expect(solar.FORECAST_CYCLE_JOBS).toEqual(['near_term_batch_evaluation', 'intraday_forecast_refresh']);
    expect(solar.CYCLE_JOBS).toEqual([
      'near_term_batch_evaluation', 'intraday_forecast_refresh', 'evening_sunrise_refresh',
    ]);
  });

  it('offers the day view and the all-jobs view', () => {
    expect(query.SCHEDULER_VIEWS).toEqual(['day', 'all']);
  });
});

describe('the score ramp', () => {
  it('places each stop along the gradient by its score', () => {
    const built = ramp.buildRamp([
      { score: 1, hex: '#000000' }, { score: 2, hex: '#111111' }, { score: 5, hex: '#222222' },
    ]);
    expect(built.gradientCss).toBe('linear-gradient(90deg, #000000 0.0%, #111111 25.0%, #222222 100.0%)');
  });
});
