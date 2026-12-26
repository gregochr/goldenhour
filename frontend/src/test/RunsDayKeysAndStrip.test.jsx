import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import DayCalendar from '../components/runs/day/DayCalendar.jsx';
import DayStrip from '../components/runs/day/DayStrip.jsx';
import {
  calendarDay, calendarResponse, dayRow, pastDayResponse,
} from './runsDayFixtures.js';

// What the Runs Day calendar and strip do with a key or a pointer: which events they claim, what stays on screen.

vi.mock('../api/runsApi.js', () => ({ fetchRunCalendar: vi.fn() }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
import { fetchRunCalendar } from '../api/runsApi.js';

const TODAY = '2026-11-02';

function calendar(over = {}) {
  const onPick = vi.fn();
  const onClose = vi.fn();
  render(
    <DayCalendar
      id="cal"
      date={TODAY}
      today={TODAY}
      earliestDay="2026-09-20"
      onPick={onPick}
      onClose={onClose}
      anchorRef={{ current: null }}
      {...over}
    />,
  );
  return { onPick, onClose, grid: screen.getByTestId('runs-cal-grid') };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-02T12:00:00Z') });
  fetchRunCalendar.mockReset();
  fetchRunCalendar.mockResolvedValue(calendarResponse([calendarDay('2026-11-01')]));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('DayCalendar claims the keys it handles', () => {
  it.each(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Enter', ' '])(
    'prevents the default of %j',
    (key) => {
      const { grid } = calendar();
      expect(fireEvent.keyDown(grid, { key })).toBe(false);
    },
  );

  it('leaves an unknown key and a modified one alone', () => {
    const { grid } = calendar();
    expect(fireEvent.keyDown(grid, { key: 'a' })).toBe(true);
    expect(fireEvent.keyDown(grid, { key: 'Tab' })).toBe(true);
    expect(fireEvent.keyDown(grid, { key: 'ArrowLeft', ctrlKey: true })).toBe(true);
  });

  it('claims the Escape that closes it', () => {
    const { onClose } = calendar();
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false);
    expect(onClose).toHaveBeenCalledWith(true);
  });
});

describe('DayCalendar across a month change', () => {
  it('keeps the same focused grid and the same cell for a day both months draw', () => {
    const { grid } = calendar();
    expect(document.activeElement).toBe(grid);
    const sharedCell = screen.getByTestId('runs-cal-cell-2026-11-01');
    fireEvent.keyDown(grid, { key: 'PageUp' });
    expect(screen.getByTestId('runs-cal-month')).toHaveTextContent('October 2026');
    expect(screen.getByTestId('runs-cal-grid')).toBe(grid);
    expect(document.activeElement).toBe(grid);
    expect(sharedCell.isConnected).toBe(true);
    expect(sharedCell).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps the month buttons as the same nodes, so a pressed one keeps focus', () => {
    calendar();
    const prev = screen.getByTestId('runs-cal-prev');
    prev.focus();
    fireEvent.click(prev);
    expect(screen.getByTestId('runs-cal-prev')).toBe(prev);
    expect(document.activeElement).toBe(prev);
  });
});

/** A past day whose second run starts in the evening, past the middle of the strip, with a long served note. */
const LONG_NOTE = 'Some regions errored while the forecast batch was running';
const stripDay = () => pastDayResponse([
  dayRow({ id: 'job-1', jobRunId: 1, startedAt: '2026-11-01T02:00:00Z', endedAt: '2026-11-01T02:01:00Z' }),
  dayRow({
    id: 'job-2', jobRunId: 2, startedAt: '2026-11-01T20:00:00Z', endedAt: '2026-11-01T20:01:00Z',
    status: 'PARTIAL', note: LONG_NOTE, noteTone: 'WARN',
  }),
], { sunriseAt: '2026-11-01T07:40:00Z', sunsetAt: '2026-11-01T16:30:00Z' });

/** The x of a drawn tooltip, from its translate(). */
const tooltipX = () => Number(/translate\(([-\d.]+)/.exec(screen.getByTestId('runs-strip-tooltip').getAttribute('transform'))[1]);
const blockX = (id) => Number(screen.getByTestId(`runs-strip-block-${id}`).querySelector('rect').getAttribute('x'));

describe('DayStrip tooltip', () => {
  it('sits right of an early block and left of a late one, so it stays on the card', () => {
    render(<DayStrip day={stripDay()} onSelect={vi.fn()} />);
    fireEvent.focus(screen.getByTestId('runs-strip-block-job-1'));
    expect(tooltipX()).toBeGreaterThan(blockX('job-1'));
    fireEvent.focus(screen.getByTestId('runs-strip-block-job-2'));
    expect(tooltipX()).toBeLessThan(blockX('job-2'));
  });

  it('cuts a line longer than 34 characters to 33 and an ellipsis', () => {
    render(<DayStrip day={stripDay()} onSelect={vi.fn()} />);
    fireEvent.focus(screen.getByTestId('runs-strip-block-job-2'));
    const lines = [...screen.getByTestId('runs-strip-tooltip').querySelectorAll('text')].map((t) => t.textContent);
    expect(lines.at(-1)).toBe(`${LONG_NOTE.slice(0, 33)}…`);
  });

  it('shows on pointer over and goes when the pointer leaves', () => {
    render(<DayStrip day={stripDay()} onSelect={vi.fn()} />);
    const block = screen.getByTestId('runs-strip-block-job-1');
    fireEvent.mouseEnter(block);
    expect(screen.getByTestId('runs-strip-tooltip')).toBeInTheDocument();
    fireEvent.mouseLeave(block);
    expect(screen.queryByTestId('runs-strip-tooltip')).toBeNull();
  });
});

describe('DayStrip block keys', () => {
  it('selects on Enter and Space, claiming both, and leaves any other key alone', () => {
    const onSelect = vi.fn();
    render(<DayStrip day={stripDay()} onSelect={onSelect} />);
    const block = screen.getByTestId('runs-strip-block-job-1');
    expect(fireEvent.keyDown(block, { key: 'a' })).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(block, { key: 'Enter' })).toBe(false);
    expect(fireEvent.keyDown(block, { key: ' ' })).toBe(false);
    expect(onSelect.mock.calls).toEqual([['job-1'], ['job-1']]);
  });
});
