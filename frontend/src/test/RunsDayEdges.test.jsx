import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, screen, fireEvent, act } from '@testing-library/react';
import DayCalendar from '../components/runs/day/DayCalendar.jsx';
import DayStrip from '../components/runs/day/DayStrip.jsx';
import ExternalCallsTable from '../components/runs/day/ExternalCallsTable.jsx';
import RunsDayView from '../components/runs/day/RunsDayView.jsx';
import useRunDay from '../hooks/useRunDay.js';
import {
  calendarResponse, callService, callsResponse, dayResponse, dayRow, pastDayResponse,
} from './runsDayFixtures.js';

// The edges of the Runs Day view: keys at the limits, the strip's geometry, what is announced, and late answers.

vi.mock('../api/runsApi.js', () => ({ fetchRunCalendar: vi.fn(), fetchRunCalls: vi.fn(), fetchRunDay: vi.fn() }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
import { fetchRunCalendar, fetchRunCalls, fetchRunDay } from '../api/runsApi.js';

/** The strip's plot when nothing has measured it: the 1000 fallback less the gutter and right pad. */
const PLOT_W = 1000 - 128 - 8;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-02T09:26:00Z') });
  vi.clearAllMocks();
  fetchRunCalendar.mockResolvedValue(calendarResponse([]));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function calendar(over = {}) {
  render(
    <DayCalendar
      id="cal"
      date="2026-11-02"
      today="2026-11-02"
      earliestDay="2026-09-20"
      onPick={vi.fn()}
      onClose={vi.fn()}
      anchorRef={{ current: null }}
      {...over}
    />,
  );
}

describe('DayCalendar edges', () => {
  it('keeps the Escape that closes it from the listeners behind it', () => {
    calendar();
    const panelEscape = vi.fn();
    document.addEventListener('keydown', panelEscape);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    document.removeEventListener('keydown', panelEscape);
    expect(panelEscape).not.toHaveBeenCalled();
  });

  it('End goes to the Sunday of the cursor\'s week, no further', () => {
    calendar({ date: '2026-10-28' });
    fireEvent.keyDown(screen.getByTestId('runs-cal-grid'), { key: 'End' });
    expect(screen.getByTestId('runs-cal-cell-2026-11-01')).toHaveAttribute('data-cursor', 'true');
  });

  it('announces the month\'s loading and failure politely', () => {
    calendar();
    expect(screen.getByTestId('runs-cal-loading').parentElement).toHaveAttribute('aria-live', 'polite');
  });
});

function dayView({ data, date, error = null }) {
  const onDateChange = vi.fn();
  render(
    <RunsDayView
      day={{ data, loading: false, error, refresh: vi.fn() }}
      date={date}
      onDateChange={onDateChange}
      filter="all"
      onFilterChange={vi.fn()}
      panelOpen={false}
      onOpenDetail={vi.fn()}
    />,
  );
  return { onDateChange };
}

describe('Day view edges', () => {
  it('leaves Shift+Left to the browser', () => {
    const { onDateChange } = dayView({ data: dayResponse([dayRow()]), date: null });
    expect(fireEvent.keyDown(document.body, { key: 'ArrowLeft', shiftKey: true })).toBe(true);
    expect(onDateChange).not.toHaveBeenCalled();
  });

  it('leaves Left alone on the earliest day', () => {
    const data = pastDayResponse([dayRow()], { date: '2026-09-20', earliestDay: '2026-09-20' });
    const { onDateChange } = dayView({ data, date: '2026-09-20' });
    expect(fireEvent.keyDown(document.body, { key: 'ArrowLeft' })).toBe(true);
    expect(onDateChange).not.toHaveBeenCalled();
  });

  it('announces a failed refresh as a status', () => {
    dayView({ data: dayResponse([dayRow()]), date: null, error: 'network down' });
    expect(screen.getByRole('status')).toHaveTextContent("Couldn't refresh this day: network down.");
  });
});

const rectOf = (id) => screen.getByTestId(`runs-strip-block-${id}`).querySelector('rect');
const strip = (day, over = {}) => render(<DayStrip day={day} onSelect={vi.fn()} {...over} />);

describe('DayStrip geometry and state', () => {
  it('never draws a block narrower than 5 units', () => {
    strip(dayResponse([dayRow({ endedAt: '2026-11-02T06:00:01Z', durationSeconds: 1 })]));
    expect(rectOf('job-9001')).toHaveAttribute('width', '5');
  });

  it('shades from sunset to midnight', () => {
    strip(pastDayResponse([dayRow()], { sunsetAt: '2026-11-01T18:00:00Z' }));
    expect(Number(screen.getByTestId('runs-strip-night-pm').getAttribute('width'))).toBeCloseTo(PLOT_W * 0.25, 6);
  });

  it('ends a running block at now', () => {
    strip(dayResponse([dayRow({ status: 'RUNNING', endedAt: null, durationSeconds: null })]));
    // 06:00 to 09:26 is 206 of the day's 1440 minutes.
    expect(Number(rectOf('job-9001').getAttribute('width'))).toBeCloseTo((PLOT_W * 206) / 1440, 6);
  });

  it('draws no "now" and no still-to-come tint on a past day', () => {
    strip(pastDayResponse([dayRow()]));
    expect(screen.queryByTestId('runs-strip-now')).toBeNull();
    expect(screen.getByTestId('runs-strip-svg').querySelector('.fill-wash\\/3')).toBeNull();
  });

  it('anchors the last tick at its end, so its label stays inside the drawing', () => {
    strip(pastDayResponse([dayRow()]));
    const anchors = [...screen.getByTestId('runs-strip-svg').querySelectorAll('text.fill-ink-3[text-anchor]')]
      .map((t) => t.getAttribute('text-anchor'));
    expect(anchors.at(-1)).toBe('end');
    expect(new Set(anchors.slice(0, -1))).toEqual(new Set(['middle']));
  });

  it('closes the tooltip when the block loses focus', () => {
    strip(pastDayResponse([dayRow()]));
    fireEvent.focus(screen.getByTestId('runs-strip-block-job-9001'));
    fireEvent.blur(screen.getByTestId('runs-strip-block-job-9001'));
    expect(screen.queryByTestId('runs-strip-tooltip')).toBeNull();
  });

  it('rings the open row\'s block and no other', () => {
    strip(pastDayResponse([dayRow(), dayRow({ id: 'job-2', jobRunId: 2 })]), { selectedId: 'job-2' });
    expect(rectOf('job-2')).toHaveClass('stroke-on');
    expect(rectOf('job-9001')).not.toHaveClass('stroke-on');
  });
});

describe('ExternalCallsTable rows', () => {
  it('keeps a batch row and a direct row of the same service and purpose apart', async () => {
    const error = vi.spyOn(console, 'error');
    fetchRunCalls.mockResolvedValue(callsResponse([
      callService({ service: 'anthropic', label: 'Anthropic' }),
      callService({ service: 'anthropic', label: 'Anthropic', batches: 2, requests: 9 }),
    ]));
    render(<ExternalCallsTable runId="job-9001" logged />);
    expect(await screen.findAllByTestId('runs-calls-row-anthropic')).toHaveLength(2);
    expect(error).not.toHaveBeenCalled();
  });
});

/** A request the test settles by hand. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const answer = (date, name) => pastDayResponse([dayRow({ name })], { date });

describe('useRunDay late answers', () => {
  it('drops an answer, or a failure, for a day the reader has left', async () => {
    const requests = [deferred(), deferred(), deferred()];
    requests.forEach((r) => fetchRunDay.mockReturnValueOnce(r.promise));
    const { result, rerender } = renderHook(({ date }) => useRunDay(date), { initialProps: { date: '2026-10-29' } });
    rerender({ date: '2026-10-30' });
    rerender({ date: '2026-10-31' });
    await act(async () => requests[2].resolve(answer('2026-10-31', 'third')));
    await act(async () => requests[0].resolve(answer('2026-10-29', 'first')));
    await act(async () => requests[1].reject(new Error('late')));
    expect(result.current.data.date).toBe('2026-10-31');
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it.each([
    ['answer', (r) => r.resolve(answer('2026-10-29', 'first'))],
    ['failure', (r) => r.reject(new Error('late'))],
  ])('keeps the new day\'s failure on screen over a late %s for the day left behind', async (kind, settle) => {
    const left = deferred();
    const shown = deferred();
    fetchRunDay.mockReturnValueOnce(left.promise).mockReturnValueOnce(shown.promise);
    const { result, rerender } = renderHook(({ date }) => useRunDay(date), { initialProps: { date: '2026-10-29' } });
    rerender({ date: '2026-10-30' });
    await act(async () => shown.reject(new Error('network down')));
    await act(async () => settle(left));
    expect(result.current.error).toBe('network down');
    expect(result.current.loading).toBe(false);
  });

  it('keeps the newer answer when an older request of the same day answers or fails after it', async () => {
    const requests = [deferred(), deferred(), deferred()];
    requests.forEach((r) => fetchRunDay.mockReturnValueOnce(r.promise));
    const { result } = renderHook(() => useRunDay('2026-10-31'));
    act(() => {
      result.current.refresh();
      result.current.refresh();
    });
    await act(async () => requests[2].resolve(answer('2026-10-31', 'newest')));
    await act(async () => requests[0].resolve(answer('2026-10-31', 'oldest')));
    await act(async () => requests[1].reject(new Error('late')));
    expect(result.current.data.runs[0].name).toBe('newest');
    expect(result.current.error).toBeNull();
  });
});
