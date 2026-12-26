import { useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react';
import DayPicture from '../components/scheduler/day/DayPicture.jsx';
import { useIsMobile } from '../hooks/useIsMobile.js';
import usePanelReturnFocus from '../hooks/usePanelReturnFocus.js';
import { buildRows } from '../utils/schedulerDay.js';
import { buildLinks, buildRepeatingRows } from '../utils/schedulerDayOverlays.js';
import { NIGHTLY, catalogue, pollingJob, solarJob, tideJob } from './schedulerFixtures.js';
import { briefFire as fire, dayData, dayFire, dayJob, dayRepeatingJob } from './schedulerDayFixtures.js';

vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn() }));

// Pins the Day picture's behaviour on its own (props built as useDayJobsModel builds them), ahead of splitting it.
// jsdom measures no width, so the plot is MIN_PLOT_WIDTH (360px) unless a test stubs clientWidth: x = hours * 15.

const NOON = Date.parse('2026-11-03T12:00:00Z');
const POLL = 'aurora_polling';
const SLEEPER = 'dormant_account_sweep';

const SOLAR = solarJob({
  catalogue: catalogue({ alias: 'The main one', usesClaude: true, resultsCollectedBy: [POLL] }),
});
const TIDE = tideJob({ catalogue: catalogue({ alias: 'The tide fetcher' }) });
const SLEEPING = tideJob({
  jobKey: SLEEPER, displayName: 'Dormant Account Sweep', status: 'PAUSED', catalogue: catalogue({ alias: 'The tidy-up' }),
});
const POLLING = pollingJob({ catalogue: catalogue({ alias: 'The weather watcher' }) });
const JOBS = [SOLAR, TIDE, SLEEPING, POLLING];

const toRun = (at) => fire(at, { status: 'SCHEDULED', startedAt: null, completedAt: null });

const WINDOW = {
  jobKey: NIGHTLY, event: 'SUNRISE', eventAt: '2026-11-03T07:03:00Z', opensAt: '2026-11-03T06:43:00Z',
  closesAt: '2026-11-03T08:03:00Z', startGraceMinutes: 30, budgetMinutes: null,
};

const nightlyEntry = (fires) => dayJob({ fires });
const tideEntry = (fires = [fire('2026-11-03T02:00:00Z')]) => dayJob({ jobKey: 'tide_refresh', displayName: 'Tide Refresh', fires });
const sleeperEntry = () => dayJob({
  jobKey: SLEEPER, displayName: 'Dormant Account Sweep',
  fires: [dayFire({ at: '2026-11-03T10:15:00Z', status: 'PAUSED', startedAt: null, completedAt: null })],
});
const pollEntry = (overrides = {}) => dayRepeatingJob({
  ticks: null,
  problems: [
    { status: 'FAILED', at: '2026-11-03T03:00:00Z', summary: 'Anthropic API timed out' },
    { status: 'PARTIAL', at: '2026-11-03T04:00:00Z', summary: null },
  ],
  schedule: { scheduleType: 'FIXED_DELAY', cronExpression: null, delayMs: 60_000, timeZone: null },
  ...overrides,
});

const RICH = dayData({
  jobs: [
    nightlyEntry([fire('2026-11-03T03:00:00Z', { summary: '3 of 3 batches submitted' }), toRun('2026-11-03T13:00:00Z')]),
    tideEntry(),
    sleeperEntry(),
    pollEntry(),
  ],
  watchdog: [WINDOW],
});

/** The props DayJobsTab hands the picture for a served day and jobs list. */
function propsFor({ day = RICH, jobs = JOBS, ...rest } = {}) {
  const rows = buildRows(day, jobs);
  const repeatingRows = buildRepeatingRows(day, jobs);
  const links = buildLinks(jobs, [...rows, ...repeatingRows].map((row) => row.jobKey));
  return { day, rows, repeatingRows, links, nowMs: NOON, onSelect: vi.fn(), ...rest };
}

function mount(options) {
  const props = propsFor(options);
  const view = render(<DayPicture {...props} />);
  const rerender = (next) => view.rerender(<DayPicture {...props} {...next} />);
  return { ...view, props, rerender };
}

/** The picture beside its panel's focus return, as DayJobsTab holds it. */
function WithPanel({ props }) {
  const rootRef = useRef(null);
  const [selectedKey, setSelectedKey] = useState(null);
  const onSelect = usePanelReturnFocus({ rootRef, selectedKey, onSelect: setSelectedKey });
  return (
    <div ref={rootRef}>
      <DayPicture {...props} selectedKey={selectedKey} onSelect={onSelect} />
      <button type="button" data-testid="close-panel" onClick={() => setSelectedKey(null)}>Close</button>
    </div>
  );
}

WithPanel.propTypes = { props: PropTypes.object.isRequired };

const testId = (id) => screen.getByTestId(id);
const maybe = (id) => screen.queryByTestId(id);
const tipNode = () => screen.queryByRole('tooltip');
const tipText = () => [...tipNode().children].map((node) => node.textContent);
const tipAt = () => [tipNode().style.getPropertyValue('--tip-x'), tipNode().style.getPropertyValue('--tip-y')];
const rowOf = (key) => testId(`scheduler-row-${key}`);
const enter = (id) => fireEvent.mouseEnter(testId(id));
const leave = (id) => fireEvent.mouseLeave(testId(id));
const escape = (target = document.body) => fireEvent.keyDown(target, { key: 'Escape' });
const attr = (id, name) => testId(id).getAttribute(name);

/** Every node with a test id, in the order it is drawn. */
const drawn = (root) => [...root.querySelectorAll('[data-testid]')].map((node) => node.dataset.testid);

/** Lays the plot out at a width: useElementWidth reads clientWidth. */
function stubWidth(width) {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
}

beforeEach(() => {
  useIsMobile.mockReturnValue(false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const MARKS = [
  {
    kind: 'a fire', id: `scheduler-fire-${NIGHTLY}-0`,
    words: ['Nightly batch evaluation', 'OK · 03:00 · 55s', '3 of 3 batches submitted', 'Watchdog window 06:43–08:03Sunrise', 'The main one'],
    at: ['57px', '0px'],
  },
  {
    kind: 'a would-be fire', id: `scheduler-wouldbe-${SLEEPER}-0`,
    words: ['Dormant Account Sweep', 'Paused · 10:15', 'Would have fired, but the job is paused.', 'The tidy-up'],
    at: ['96px', '6px'],
  },
  {
    kind: 'a watchdog band', id: `scheduler-watchdog-${NIGHTLY}`,
    words: ['Nightly batch evaluation', 'Watchdog window 06:43–08:03Sunrise', 'The main one'],
    at: ['96px', '86px'],
  },
  {
    kind: 'a watchdog deadline', id: `scheduler-watchdog-deadline-${NIGHTLY}`,
    words: ['Nightly batch evaluation', 'Watchdog window 06:43–08:03Sunrise', 'The main one'],
    at: ['96px', '86px'],
  },
  {
    kind: 'a failed problem', id: `scheduler-problem-${POLL}-0`,
    words: ['Aurora Polling', 'Failed · 03:00', 'Anthropic API timed out', 'The weather watcher'],
    at: ['57px', '54px'],
  },
  {
    kind: 'a partial problem with no summary', id: `scheduler-problem-${POLL}-1`,
    words: ['Aurora Polling', 'Partial · 04:00', 'The weather watcher'],
    at: ['72px', '70px'],
  },
];

describe('tooltips on marks', () => {
  it.each(MARKS)('opens on hover of $kind, with its words and place, and closes on leave and on Escape', ({ id, words, at }) => {
    mount();
    expect(tipNode()).toBeNull();
    enter(id);
    expect(tipText()).toEqual(words);
    expect(tipAt()).toEqual(at);
    leave(id);
    expect(tipNode()).toBeNull();
    enter(id);
    expect(escape()).toBe(false);
    expect(tipNode()).toBeNull();
  });

  it('moves from one mark to the next, and leaving the old one does not close the new one', () => {
    mount();
    enter(`scheduler-fire-${NIGHTLY}-0`);
    enter('scheduler-fire-tide_refresh-0');
    expect(tipText()[0]).toBe('Tide Refresh');
    leave(`scheduler-fire-${NIGHTLY}-0`);
    expect(tipText()[0]).toBe('Tide Refresh');
    leave('scheduler-fire-tide_refresh-0');
    expect(tipNode()).toBeNull();
  });

  it('gives two fires at the same minute their own tooltips, both drawn as ticks', () => {
    mount({
      day: dayData({
        jobs: [nightlyEntry([
          fire('2026-11-03T03:00:00Z', { summary: 'first' }),
          fire('2026-11-03T03:00:00Z', { summary: 'second', status: 'FAILED' }),
        ])],
      }),
    });
    expect(attr(`scheduler-fire-${NIGHTLY}-0`, 'data-shape')).toBe('tick');
    expect(attr(`scheduler-fire-${NIGHTLY}-1`, 'data-shape')).toBe('tick');
    enter(`scheduler-fire-${NIGHTLY}-0`);
    expect(tipText()).toContain('first');
    enter(`scheduler-fire-${NIGHTLY}-1`);
    expect(tipText()).toContain('second');
  });

  it('gives each fire of a row the window only when it owns it', () => {
    mount({ day: dayData({ jobs: [nightlyEntry([fire('2026-11-03T03:00:00Z'), fire('2026-11-03T09:00:00Z')])], watchdog: [WINDOW] }) });
    enter(`scheduler-fire-${NIGHTLY}-0`);
    expect(tipText()).toContain('Watchdog window 06:43–08:03Sunrise');
    enter(`scheduler-fire-${NIGHTLY}-1`);
    expect(tipText()).not.toContain('Watchdog window 06:43–08:03Sunrise');
  });

  it('keeps the window in the tooltip when the axis cuts it away, and draws no band', () => {
    mount({ day: dayData({ jobs: [nightlyEntry([fire('2026-11-03T03:00:00Z')])], watchdog: [WINDOW] }), zoom: 'closeup' });
    expect(maybe(`scheduler-watchdog-${NIGHTLY}`)).toBeNull();
    enter(`scheduler-fire-${NIGHTLY}-0`);
    expect(tipText()).toContain('Watchdog window 06:43–08:03Sunrise');
    act(() => rowOf(NIGHTLY).focus());
    expect(tipText()).toContain('Watchdog window 06:43–08:03Sunrise');
  });
});

describe('tooltips on row labels', () => {
  const LABELS = [
    {
      key: NIGHTLY, name: 'Nightly batch evaluation, last run ok at 03:00, took 55s, uses Claude, The main one',
      words: ['Nightly batch evaluation', 'OK · 03:00 · 55s', '3 of 3 batches submitted', 'Watchdog window 06:43–08:03Sunrise', 'The main one'],
      at: ['20px', '0px'],
    },
    {
      key: SLEEPER, name: 'Dormant Account Sweep, paused, would-be fire at 10:15, The tidy-up',
      words: ['Dormant Account Sweep', 'Paused · 10:15', 'The tidy-up'],
      at: ['20px', '110px'],
    },
    {
      key: POLL, name: 'Aurora Polling, every 1 min, 2 problems, The weather watcher',
      words: ['Aurora Polling', 'every 1 min', '2 problems today', 'The weather watcher'],
      at: ['20px', '54px'],
    },
  ];

  it.each(LABELS)('$key opens on focus with its words and place, names itself and closes on blur, leave and Escape', ({
    key, name, words, at,
  }) => {
    mount();
    const row = rowOf(key);
    expect(row).toHaveAccessibleName(name);
    expect(row).not.toHaveAttribute('aria-describedby');
    act(() => row.focus());
    expect(tipText()).toEqual(words);
    expect(tipAt()).toEqual(at);
    expect(row).toHaveAttribute('aria-describedby', tipNode().id);
    expect(tipNode().id).toBe('scheduler-day-tooltip');
    act(() => row.blur());
    expect(tipNode()).toBeNull();
    expect(row).not.toHaveAttribute('aria-describedby');
    fireEvent.mouseEnter(row);
    expect(tipText()).toEqual(words);
    fireEvent.mouseLeave(row);
    expect(tipNode()).toBeNull();
    act(() => row.focus());
    expect(escape(row)).toBe(false);
    expect(tipNode()).toBeNull();
    expect(row).toHaveFocus();
  });

  it('describes only the row the open tooltip is for, and none for a mark', () => {
    mount();
    act(() => rowOf(NIGHTLY).focus());
    expect(screen.getAllByRole('button').filter((row) => row.hasAttribute('aria-describedby'))).toEqual([rowOf(NIGHTLY)]);
    enter(`scheduler-fire-${NIGHTLY}-0`);
    expect(screen.getAllByRole('button').filter((row) => row.hasAttribute('aria-describedby'))).toEqual([]);
  });

  it('anchors a label tooltip at the scroller\'s offset at the moment it opens', () => {
    mount();
    const scroller = testId('scheduler-day-scroller');
    scroller.scrollLeft = 100;
    act(() => rowOf(NIGHTLY).focus());
    expect(tipAt()[0]).toBe('96px');
    scroller.scrollLeft = 30;
    fireEvent.mouseEnter(rowOf(SLEEPER));
    expect(tipAt()[0]).toBe('50px');
  });

  it('says "on this day" when the day is not today', () => {
    mount({ day: { ...RICH, isToday: false } });
    act(() => rowOf(POLL).focus());
    expect(tipText()).toContain('2 problems on this day');
  });
});

describe('the tooltip\'s edges', () => {
  const edgeDay = dayData({
    jobs: [tideEntry([fire('2026-11-03T00:00:00Z'), fire('2026-11-03T23:59:00Z')])],
  });

  it('places the first and the last mark at 360px, keeping the box inside', () => {
    mount({ day: edgeDay });
    enter('scheduler-fire-tide_refresh-0');
    expect(tipAt()).toEqual(['12px', '0px']);
    enter('scheduler-fire-tide_refresh-1');
    expect(tipAt()).toEqual(['96px', '0px']);
  });

  it('follows a wider plot', () => {
    stubWidth(900);
    mount({ day: edgeDay });
    expect(attr('scheduler-day-svg', 'width')).toBe('900');
    enter('scheduler-fire-tide_refresh-1');
    expect(tipAt()[0]).toBe('636px');
  });

  it('is narrower on a phone', () => {
    useIsMobile.mockReturnValue(true);
    mount({ day: edgeDay });
    enter('scheduler-fire-tide_refresh-1');
    expect(tipAt()[0]).toBe('156px');
  });

  it('sits below a mark near the top and above one near the bottom', () => {
    const many = dayData({
      jobs: Array.from({ length: 6 }, (_, i) => dayJob({
        jobKey: `job_${i}`, displayName: `Job ${i}`, fires: [fire(`2026-11-03T0${i + 1}:00:00Z`)],
      })),
    });
    mount({ day: many, jobs: [] });
    enter('scheduler-fire-job_0-0');
    expect(tipAt()[1]).toBe('62px');
    enter('scheduler-fire-job_5-0');
    expect(tipAt()[1]).toBe('110px');
  });
});

describe('the life of an open tooltip', () => {
  it('is closed by a click on a mark, which opens the panel with no opener', () => {
    const { props } = mount();
    enter(`scheduler-fire-${NIGHTLY}-0`);
    fireEvent.click(testId(`scheduler-fire-${NIGHTLY}-0`));
    expect(tipNode()).toBeNull();
    expect(props.onSelect).toHaveBeenCalledExactlyOnceWith(NIGHTLY, null);
  });

  it.each([
    [`scheduler-wouldbe-${SLEEPER}-0`, SLEEPER],
    [`scheduler-day-row-${POLL}`, POLL],
  ])('%s opens its panel on a click, with no opener', (id, key) => {
    const { props } = mount();
    fireEvent.click(testId(id));
    expect(props.onSelect).toHaveBeenCalledExactlyOnceWith(key, null);
  });

  it('closes when the day object, the zoom or the selected job changes', () => {
    const { rerender } = mount();
    enter(`scheduler-fire-${NIGHTLY}-0`);
    rerender({ day: { ...RICH } });
    expect(tipNode()).toBeNull();
    enter(`scheduler-fire-${NIGHTLY}-0`);
    rerender({ day: { ...RICH }, zoom: 'closeup' });
    expect(tipNode()).toBeNull();
    enter(`scheduler-fire-${NIGHTLY}-0`);
    rerender({ day: { ...RICH }, zoom: 'closeup', selectedKey: NIGHTLY });
    expect(tipNode()).toBeNull();
  });

  it('reads the new words when the jobs list reloads while the day is the same', () => {
    const { rerender, props } = mount();
    enter('scheduler-fire-tide_refresh-0');
    const renamed = JOBS.map((job) => (job === TIDE ? { ...job, catalogue: catalogue({ alias: 'Renamed' }) } : job));
    rerender({ ...propsFor({ jobs: renamed }), onSelect: props.onSelect });
    expect(tipText()).toContain('Renamed');
  });

  it('hides while its thing is gone, and then leaves Escape alone and forgets the tooltip', () => {
    const { rerender } = mount();
    enter('scheduler-fire-tide_refresh-0');
    const without = propsFor({ day: RICH }).rows.filter((row) => row.jobKey !== 'tide_refresh');
    rerender({ rows: without });
    expect(tipNode()).toBeNull();
    rerender({});
    expect(tipText()[0]).toBe('Tide Refresh');
    rerender({ rows: without });
    // Not prevented: the key is the job panel's.
    expect(escape()).toBe(true);
    rerender({});
    expect(tipNode()).toBeNull();
  });

  it('keeps a focused row label, its node and its tooltip through a reorder, an addition and a removal', () => {
    const { rerender } = mount();
    const row = rowOf(NIGHTLY);
    act(() => row.focus());
    const rows = propsFor().rows;
    const extra = { ...rows[0], jobKey: 'extra', name: 'Extra' };
    rerender({ rows: [extra, rows[2], rows[1]] });
    expect(rowOf(NIGHTLY)).toBe(row);
    expect(row).toHaveFocus();
    expect(tipText()[0]).toBe('Nightly batch evaluation');
    expect(tipAt()[1]).toBe('0px');
  });

  it('keeps the tooltip while the clock moves', () => {
    const { rerender } = mount();
    enter(`scheduler-fire-${NIGHTLY}-0`);
    rerender({ nowMs: NOON + 30_000 });
    expect(tipNode()).not.toBeNull();
  });
});

describe('rows, keys and pressing', () => {
  it('passes the row label to onSelect on click, Enter and Space, and ignores other keys', () => {
    const { props } = mount();
    const row = rowOf(NIGHTLY);
    fireEvent.click(row);
    expect(fireEvent.keyDown(row, { key: 'Enter' })).toBe(false);
    expect(fireEvent.keyDown(row, { key: ' ' })).toBe(false);
    expect(fireEvent.keyDown(row, { key: 'a' })).toBe(true);
    expect(props.onSelect.mock.calls).toEqual([[NIGHTLY, row], [NIGHTLY, row], [NIGHTLY, row]]);
    const poll = rowOf(POLL);
    fireEvent.click(poll);
    expect(props.onSelect).toHaveBeenLastCalledWith(POLL, poll);
  });

  it('marks the selected row and dims the unrelated ones, keeping the linked poller', () => {
    mount({ selectedKey: NIGHTLY });
    expect(rowOf(NIGHTLY)).toHaveAttribute('data-selected', 'true');
    expect(rowOf(NIGHTLY)).toHaveClass('bg-skyeval-version/10');
    expect(rowOf('tide_refresh')).toHaveAttribute('data-selected', 'false');
    expect(rowOf('tide_refresh')).toHaveAttribute('data-dimmed', 'true');
    expect(rowOf('tide_refresh')).toHaveClass('opacity-25');
    expect(rowOf(POLL)).toHaveAttribute('data-dimmed', 'false');
    expect(testId(`scheduler-day-row-tide_refresh`)).toHaveClass('opacity-25');
    expect(testId(`scheduler-selected-${NIGHTLY}`)).toHaveAttribute('y', String(72 - 12));
    expect(maybe('scheduler-selected-tide_refresh')).toBeNull();
  });

  it('highlights a selected repeating row and dims it when another is selected', () => {
    const view = mount({ selectedKey: POLL });
    expect(testId(`scheduler-selected-${POLL}`)).toHaveAttribute('height', '24');
    // The poller's own link keeps the nightly job; the unrelated rows dim.
    expect(rowOf(NIGHTLY)).toHaveAttribute('data-dimmed', 'false');
    expect(rowOf('tide_refresh')).toHaveAttribute('data-dimmed', 'true');
    view.rerender({ selectedKey: 'tide_refresh' });
    expect(testId(`scheduler-day-row-${POLL}`).parentElement).toHaveClass('opacity-25');
    expect(testId(`scheduler-day-row-${POLL}`).parentElement).toHaveAttribute('data-dimmed', 'true');
  });

  it('marks a Claude job with a gold pound, and only that', () => {
    mount();
    expect(testId(`scheduler-pound-${NIGHTLY}`)).toHaveTextContent('£');
    expect(maybe('scheduler-pound-tide_refresh')).toBeNull();
  });

  it('on a phone draws 44px rows in a bordered scroller with a sticky label column', () => {
    useIsMobile.mockReturnValue(true);
    mount();
    expect(testId('scheduler-day-scroller')).toHaveClass('rounded-lg', 'border', 'border-line');
    expect(testId('scheduler-day-picture')).toHaveClass('min-w-[720px]');
    expect(testId('scheduler-day-labels')).toHaveClass('sticky', 'left-0', 'w-[148px]');
    expect(rowOf(NIGHTLY)).toHaveClass('h-11');
    expect(attr('scheduler-day-svg', 'height')).toBe(String(36 + 3 * 44 + 24 + 44 + 24));
  });
});

describe('where focus goes when the panel closes', () => {
  it.each([
    ['a mark', `scheduler-fire-${NIGHTLY}-0`, NIGHTLY],
    ['a would-be fire', `scheduler-wouldbe-${SLEEPER}-0`, SLEEPER],
    ['a repeating row\'s marks', `scheduler-day-row-${POLL}`, POLL],
    ['a row label', `scheduler-row-tide_refresh`, 'tide_refresh'],
  ])('goes to the job\'s row label after %s opened it', (_, id, key) => {
    render(<WithPanel props={propsFor()} />);
    fireEvent.click(testId(id));
    expect(rowOf(key)).toHaveAttribute('data-selected', 'true');
    fireEvent.click(testId('close-panel'));
    expect(rowOf(key)).toHaveFocus();
  });
});

describe('what the picture draws, and in what order', () => {
  it('lists the labels in row order with the divider between the two kinds', () => {
    mount();
    const labels = testId('scheduler-day-labels');
    expect(drawn(labels)).toEqual([
      'scheduler-row-tide_refresh', `scheduler-row-${NIGHTLY}`, `scheduler-pound-${NIGHTLY}`, `scheduler-row-${SLEEPER}`,
      'scheduler-day-repeating-divider', `scheduler-row-${POLL}`,
    ]);
    expect(labels).toHaveClass('shrink-0', 'pt-9', 'w-[200px]');
  });

  it('paints the night, grid and sun first, then the rows, arrows and overlay, then Now', () => {
    const renderOverlay = vi.fn(() => <rect data-testid="overlay" />);
    mount({ renderOverlay });
    const ids = drawn(testId('scheduler-day-svg'));
    expect(ids).toEqual([
      'scheduler-day-night', 'scheduler-day-night',
      ...['00:00', '03:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00', '24:00'].map((l) => `scheduler-day-grid-${l}`),
      'scheduler-day-sunrise', 'scheduler-day-sunset', 'scheduler-day-repeating-rule', 'scheduler-day-content',
      'scheduler-day-row-tide_refresh', 'scheduler-fire-tide_refresh-0', 'scheduler-mark-tide_refresh-0',
      'scheduler-dot-tide_refresh-0', 'scheduler-time-tide_refresh-0',
      `scheduler-day-row-${NIGHTLY}`, `scheduler-watchdog-${NIGHTLY}`, `scheduler-fire-${NIGHTLY}-0`,
      `scheduler-mark-${NIGHTLY}-0`, `scheduler-dot-${NIGHTLY}-0`, `scheduler-time-${NIGHTLY}-0`,
      `scheduler-fire-${NIGHTLY}-1`, `scheduler-mark-${NIGHTLY}-1`, `scheduler-dot-${NIGHTLY}-1`, `scheduler-time-${NIGHTLY}-1`,
      `scheduler-watchdog-deadline-${NIGHTLY}`,
      `scheduler-day-row-${SLEEPER}`, `scheduler-wouldbe-${SLEEPER}-0`, `scheduler-wouldbe-mark-${SLEEPER}-0`,
      `scheduler-wouldbe-time-${SLEEPER}-0`,
      `scheduler-day-row-${POLL}`, `scheduler-band-${POLL}`, `scheduler-band-rect-${POLL}`, `scheduler-band-label-${POLL}`,
      `scheduler-problem-${POLL}-0`, `scheduler-problem-${POLL}-1`,
      'scheduler-day-arrows', `scheduler-arrow-collect-${NIGHTLY}-${POLL}-0`, `scheduler-arrow-collect-${NIGHTLY}-${POLL}-1`,
      'overlay', 'scheduler-day-now',
    ]);
    const clip = testId('scheduler-day-svg').querySelector('clipPath');
    expect(testId('scheduler-day-content').getAttribute('clip-path')).toBe(`url(#${clip.id})`);
    expect(clip.querySelector('rect').getAttribute('y')).toBe('22');
    expect(clip.querySelector('rect').getAttribute('height')).toBe(String(180 - 24 - 36 + 14));
    const [geometry] = renderOverlay.mock.calls[0];
    expect(Object.keys(geometry)).toEqual(['xOf', 'width', 'height', 'rowHeight', 'rowCenters']);
    expect(geometry.rowCenters).toEqual({ tide_refresh: 48, [NIGHTLY]: 72, [SLEEPER]: 96, [POLL]: 144 });
    expect([geometry.width, geometry.height, geometry.rowHeight]).toEqual([360, 180, 24]);
    expect(geometry.xOf(NOON)).toBe(180);
    expect(maybe('overlay').previousElementSibling).toBe(testId('scheduler-day-arrows'));
  });

  it('draws the night, grid and sun lines where they belong', () => {
    mount();
    const [before, after] = screen.getAllByTestId('scheduler-day-night');
    expect([before.getAttribute('x'), before.getAttribute('width')]).toEqual(['0', String(((7 + 3 / 60) / 24) * 360)]);
    expect(Number(after.getAttribute('x'))).toBeCloseTo((16.5 / 24) * 360, 6);
    expect(before.getAttribute('y')).toBe('30');
    expect(before.getAttribute('height')).toBe(String(156 - 36 + 6));
    expect(testId('scheduler-day-grid-00:00')).toHaveAttribute('text-anchor', 'start');
    expect(testId('scheduler-day-grid-12:00')).toHaveAttribute('text-anchor', 'middle');
    expect(testId('scheduler-day-grid-24:00')).toHaveAttribute('text-anchor', 'end');
    expect(testId('scheduler-day-grid-12:00')).toHaveAttribute('y', '174');
    expect(testId('scheduler-day-sunrise')).toHaveTextContent('Sunrise 07:03');
    expect(testId('scheduler-day-sunset')).toHaveTextContent('Sunset 16:30');
    expect(testId('scheduler-day-sunrise').querySelector('text').getAttribute('y')).toBe('18');
    expect(testId('scheduler-day-sunset').querySelector('line').getAttribute('y1')).toBe('22');
    expect(testId('scheduler-day-repeating-rule')).toHaveAttribute('y1', '130');
    expect(testId('scheduler-day-sunrise').querySelector('line')).toHaveClass('stroke-skyeval-version/60');
    expect(testId('scheduler-day-sunrise').querySelector('text')).toHaveClass('fill-skyeval-version');
    expect(testId('scheduler-day-sunset').querySelector('line')).toHaveClass('stroke-sun/60');
    expect(testId('scheduler-day-sunset').querySelector('text')).toHaveClass('fill-sun');
  });

  it('leaves out the sun lines and night bands when there is no sunrise or sunset', () => {
    mount({ day: { ...RICH, sunrise: null, sunset: null } });
    expect(maybe('scheduler-day-sunrise')).toBeNull();
    expect(maybe('scheduler-day-sunset')).toBeNull();
    expect(maybe('scheduler-day-night')).toBeNull();
  });

  it('has no divider or rule without repeating jobs, and no arrows when they are off', () => {
    mount({ day: dayData({ jobs: [nightlyEntry([fire('2026-11-03T03:00:00Z')])] }), showArrows: false });
    expect(maybe('scheduler-day-repeating-divider')).toBeNull();
    expect(maybe('scheduler-day-repeating-rule')).toBeNull();
    expect(maybe('scheduler-day-arrows')).toBeNull();
    // The paused sweep is listed as paused, so it keeps its row beside the nightly job.
    expect(attr('scheduler-day-svg', 'height')).toBe(String(36 + 2 * 24 + 24));
  });

  it('draws nothing without a day axis', () => {
    const { container } = mount({ day: { ...RICH, dayStart: null } });
    expect(container).toBeEmptyDOMElement();
  });

  it('draws an empty day as a grid with no rows', () => {
    mount({ day: dayData({ jobs: [] }), jobs: [] });
    expect(screen.queryByRole('button')).toBeNull();
    expect(attr('scheduler-day-svg', 'height')).toBe('60');
    expect(testId('scheduler-day-content').querySelectorAll('[data-testid^="scheduler-day-row-"]')).toHaveLength(0);
  });

  it('draws many jobs, one 24px row each', () => {
    const many = dayData({
      jobs: Array.from({ length: 40 }, (_, i) => dayJob({
        jobKey: `job_${i}`, displayName: `Job ${String(i).padStart(2, '0')}`, fires: [fire('2026-11-03T01:00:00Z')],
      })),
    });
    mount({ day: many, jobs: [] });
    expect(screen.getAllByRole('button')).toHaveLength(40);
    expect(attr('scheduler-day-svg', 'height')).toBe(String(36 + 40 * 24 + 24));
    expect(testId('scheduler-day-row-job_39').querySelector('rect, path')).not.toBeNull();
  });

  it('says Paused for a paused job with no would-be fire, at its row', () => {
    mount({ day: dayData({ jobs: [] }) });
    expect(testId(`scheduler-paused-${SLEEPER}`)).toHaveTextContent('Paused');
    expect(testId(`scheduler-paused-${SLEEPER}`)).toHaveAttribute('y', '52');
  });
});

describe('marks that crowd each other', () => {
  it('writes a would-be time only when the next one is far enough on', () => {
    const paused = (at) => dayFire({ at, status: 'PAUSED', startedAt: null, completedAt: null });
    mount({
      day: dayData({
        jobs: [dayJob({
          jobKey: SLEEPER, displayName: 'Dormant Account Sweep',
          fires: [paused('2026-11-03T10:00:00Z'), paused('2026-11-03T12:00:00Z')],
        })],
      }),
    });
    expect(maybe(`scheduler-wouldbe-time-${SLEEPER}-0`)).toBeNull();
    expect(maybe(`scheduler-wouldbe-time-${SLEEPER}-1`)).not.toBeNull();
  });

  it('draws a fire as a tick when the bar before it reaches it', () => {
    mount({
      day: dayData({
        jobs: [tideEntry([
          fire('2026-11-03T02:00:00Z', { completedAt: '2026-11-03T04:00:00Z' }),
          fire('2026-11-03T03:00:00Z'),
        ])],
      }),
      jobs: [TIDE],
    });
    expect(attr('scheduler-fire-tide_refresh-1', 'data-shape')).toBe('tick');
  });
});

describe('the Now line', () => {
  it('is drawn at now, moving with it, with its time', () => {
    const { rerender } = mount();
    const line = () => testId('scheduler-day-now').querySelector('line');
    expect(line().getAttribute('x1')).toBe('180');
    expect(testId('scheduler-day-now')).toHaveTextContent('Now 12:00');
    expect(testId('scheduler-day-now').querySelector('text').getAttribute('x')).toBe('184');
    expect(testId('scheduler-day-now').querySelector('text').getAttribute('y')).toBe('154');
    rerender({ nowMs: NOON + 3_600_000 });
    expect(line().getAttribute('x1')).toBe('195');
    expect(testId('scheduler-day-now')).toHaveTextContent('Now 13:00');
  });

  it.each([
    ['not today', { day: { ...RICH, isToday: false } }],
    ['before the axis', { nowMs: Date.parse('2026-11-02T23:59:59Z') }],
    ['at the day\'s end', { nowMs: Date.parse('2026-11-04T00:00:00Z') }],
    ['outside the close-up', { zoom: 'closeup' }],
  ])('is absent when %s', (_, options) => {
    mount(options);
    expect(maybe('scheduler-day-now')).toBeNull();
  });

  it('is drawn at the day\'s start, and a running fire grows to it only on today', () => {
    const running = dayData({ jobs: [nightlyEntry([fire('2026-11-03T00:00:00Z', { status: 'RUNNING', completedAt: null })])] });
    const { rerender } = mount({ day: running, nowMs: Date.parse('2026-11-03T00:00:00Z') });
    expect(maybe('scheduler-day-now')).not.toBeNull();
    expect(attr(`scheduler-fire-${NIGHTLY}-0`, 'data-shape')).toBe('diamond');
    rerender({ day: running, nowMs: NOON });
    expect(attr(`scheduler-fire-${NIGHTLY}-0`, 'data-shape')).toBe('bar');
    expect(attr(`scheduler-mark-${NIGHTLY}-0`, 'width')).toBe('180');
    rerender({ day: { ...running, isToday: false }, nowMs: NOON });
    expect(attr(`scheduler-fire-${NIGHTLY}-0`, 'data-shape')).toBe('diamond');
  });
});

describe('clock-change days and midnight', () => {
  const autumn = {
    date: '2026-10-25', dayStart: '2026-10-24T23:00:00Z', dayEnd: '2026-10-26T00:00:00Z', sunrise: '2026-10-25T06:47:00Z',
    sunset: '2026-10-25T16:40:00Z', isToday: false,
  };
  const spring = {
    date: '2027-03-28', dayStart: '2027-03-28T00:00:00Z', dayEnd: '2027-03-28T23:00:00Z', sunrise: '2027-03-28T05:47:00Z',
    sunset: '2027-03-28T18:20:00Z', isToday: false,
  };

  it.each([
    ['the 25-hour autumn day', autumn, 25, '2026-10-25T00:00:00Z', 1],
    ['the 23-hour spring day', spring, 23, '2027-03-28T00:00:00Z', 0],
  ])('places fires by instant on %s', (_, extra, hours, at, hoursFromStart) => {
    mount({ day: dayData({ ...extra, jobs: [tideEntry([fire(at)])] }), jobs: [TIDE] });
    const d = attr('scheduler-mark-tide_refresh-0', 'd');
    expect(Number(d.slice(1).split(' ')[0])).toBeCloseTo((hoursFromStart / hours) * 360, 6);
    expect(testId('scheduler-day-grid-24:00')).toHaveAttribute('x', '360');
    expect(testId('scheduler-day-grid-03:00')).toHaveTextContent('03:00');
  });

  it('draws a fire on the day\'s last second and not one on the next day\'s first', () => {
    mount({
      day: dayData({ jobs: [tideEntry([fire('2026-11-03T23:59:59Z'), fire('2026-11-04T00:00:01Z'), fire('2026-11-02T23:59:59Z')])] }),
      jobs: [TIDE],
    });
    expect(maybe('scheduler-fire-tide_refresh-1')).not.toBeNull();
    expect(maybe('scheduler-fire-tide_refresh-0')).toBeNull();
    expect(maybe('scheduler-fire-tide_refresh-2')).toBeNull();
  });

  it('keeps only rows with something in the close-up, and every repeating row', () => {
    mount({
      day: dayData({
        jobs: [tideEntry([fire('2026-11-03T02:00:00Z')]), nightlyEntry([fire('2026-11-03T13:00:00Z')]), pollEntry()],
      }),
      zoom: 'closeup',
    });
    expect(maybe(`scheduler-row-${NIGHTLY}`)).toBeNull();
    expect(maybe('scheduler-row-tide_refresh')).not.toBeNull();
    expect(maybe(`scheduler-row-${POLL}`)).not.toBeNull();
    expect(attr('scheduler-day-picture', 'data-zoom')).toBe('closeup');
  });

  it('keeps a row in the close-up for a would-be fire alone', () => {
    const day = dayData({
      jobs: [dayJob({
        jobKey: SLEEPER, displayName: 'Dormant Account Sweep',
        fires: [dayFire({ at: '2026-11-03T03:00:00Z', status: 'PAUSED', startedAt: null, completedAt: null })],
      })],
    });
    mount({ day, zoom: 'closeup' });
    expect(maybe(`scheduler-row-${SLEEPER}`)).not.toBeNull();
    expect(within(testId(`scheduler-day-row-${SLEEPER}`)).getByTestId(`scheduler-wouldbe-${SLEEPER}-0`)).toBeInTheDocument();
  });
});

describe('two watchdog windows on one row', () => {
  const LATER = {
    ...WINDOW, event: 'SUNSET', eventAt: '2026-11-03T16:30:00Z', opensAt: '2026-11-03T15:00:00Z', closesAt: '2026-11-03T17:00:00Z',
  };
  const day = dayData({
    jobs: [nightlyEntry([fire('2026-11-03T03:00:00Z'), fire('2026-11-03T13:00:00Z')])],
    watchdog: [WINDOW, LATER],
  });

  it('opens each deadline\'s own tooltip', () => {
    mount({ day });
    const [first, second] = screen.getAllByTestId(`scheduler-watchdog-deadline-${NIGHTLY}`);
    fireEvent.mouseEnter(second);
    expect(tipText()).toContain('Watchdog window 15:00–17:00Sunset');
    fireEvent.mouseEnter(first);
    expect(tipText()).toContain('Watchdog window 06:43–08:03Sunrise');
  });

  it('anchors a window\'s tooltip at its deadline, not at its start', () => {
    stubWidth(900);
    mount({ day });
    const [band] = screen.getAllByTestId(`scheduler-watchdog-${NIGHTLY}`);
    const [deadline] = screen.getAllByTestId(`scheduler-watchdog-deadline-${NIGHTLY}`);
    const beside = `${((8 + 3 / 60) / 24) * 900 + 12}px`;
    fireEvent.mouseEnter(band);
    expect(tipAt()[0]).toBe(beside);
    fireEvent.mouseLeave(band);
    fireEvent.mouseEnter(deadline);
    expect(tipAt()[0]).toBe(beside);
  });

  it('draws a deadline that falls exactly on the axis start', () => {
    mount({
      day: dayData({
        jobs: [nightlyEntry([fire('2026-11-03T01:00:00Z'), fire('2026-11-03T03:00:00Z')])],
        watchdog: [{ ...WINDOW, opensAt: '2026-11-03T01:00:00Z', closesAt: '2026-11-03T02:00:00Z' }],
      }),
      zoom: 'closeup',
    });
    expect(attr(`scheduler-watchdog-deadline-${NIGHTLY}`, 'x')).toBe('-1');
  });
});

describe('what stays put', () => {
  it('keeps a fire\'s mark node when the picture is drawn again', () => {
    const { rerender } = mount();
    const mark = testId(`scheduler-fire-${NIGHTLY}-0`);
    rerender({ nowMs: NOON + 30_000 });
    expect(testId(`scheduler-fire-${NIGHTLY}-0`)).toBe(mark);
  });

  it('draws two repeating jobs in the same order in the labels and the plot', () => {
    const hourly = dayRepeatingJob({
      jobKey: 'hourly_poll', displayName: 'Hourly Poll', ticks: ['2026-11-03T01:00:00Z', '2026-11-03T02:00:00Z'],
    });
    mount({ day: dayData({ jobs: [pollEntry(), hourly] }), jobs: [] });
    expect(screen.getAllByRole('button').map((row) => row.dataset.testid))
      .toEqual(['scheduler-row-hourly_poll', `scheduler-row-${POLL}`]);
    expect(screen.getAllByTestId(/^scheduler-day-row-/).map((row) => row.dataset.testid))
      .toEqual(['scheduler-day-row-hourly_poll', `scheduler-day-row-${POLL}`]);
  });
});
