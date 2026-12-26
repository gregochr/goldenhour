import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FireMark, RepeatingMarks, WatchdogBand, WatchdogDeadline, WouldBeMark } from '../components/scheduler/day/DayMarks.jsx';
import { dayFire } from './schedulerDayFixtures.js';

// The Day picture's marks, rendered on their own: what each one is, where it sits and what it paints over what.

const inSvg = (node) => render(<svg>{node}</svg>);
const ROW = { jobKey: 'tide_refresh', scheduleType: 'CRON', paused: false };
const FIRE = dayFire();
const fire = (props) => (
  <FireMark
    row={ROW} fire={FIRE} index={0} x={100} cy={50} widthPx={40} shape="bar" gapPrevPx={Infinity} gapNextPx={Infinity}
    plotWidth={400} onSelect={() => {}} {...props}
  />
);
const mark = () => screen.getByTestId('scheduler-mark-tide_refresh-0');

describe('FireMark', () => {
  it('carries exactly its class, test id and place for a past run', () => {
    inSvg(fire({}));
    expect(mark().getAttributeNames()).toEqual(['class', 'data-testid', 'x', 'y', 'width', 'height', 'rx']);
    expect(mark()).toHaveAttribute('class', 'fill-tide stroke-tide');
    expect(mark()).toHaveAttribute('width', '40');
  });

  it('fades a future fill and dashes a paused or missed outline', () => {
    const { unmount } = inSvg(fire({ fire: dayFire({ status: 'SCHEDULED', startedAt: null, completedAt: null }) }));
    expect(mark()).toHaveAttribute('fill-opacity', '0.3');
    expect(mark()).not.toHaveAttribute('stroke-dasharray');
    unmount();
    inSvg(fire({ row: { ...ROW, paused: true }, fire: dayFire({ status: 'SCHEDULED' }) }));
    expect(mark()).toHaveAttribute('class', 'fill-none stroke-tide');
    expect(mark()).not.toHaveAttribute('fill-opacity');
    expect(mark()).toHaveAttribute('stroke-dasharray', '2 2');
  });

  it('clips a bar at the plot edge and keeps one pixel of it', () => {
    inSvg(fire({ x: 390, widthPx: 40 }));
    expect(mark()).toHaveAttribute('width', '10');
  });

  it('opens its job with no opener when clicked', () => {
    const onSelect = vi.fn();
    inSvg(fire({ onSelect }));
    fireEvent.click(screen.getByTestId('scheduler-fire-tide_refresh-0'));
    expect(onSelect).toHaveBeenCalledWith('tide_refresh', null);
  });
});

describe('WouldBeMark', () => {
  const wouldBe = (props) => (
    <WouldBeMark row={ROW} fire={dayFire()} index={1} x={100} cy={50} plotWidth={400} gapNextPx={Infinity} onSelect={() => {}} {...props} />
  );

  it('flips its time to the left at the right edge, however near the next one is', () => {
    inSvg(wouldBe({ x: 380, gapNextPx: 0 }));
    const time = screen.getByTestId('scheduler-wouldbe-time-tide_refresh-1');
    expect(time).toHaveAttribute('text-anchor', 'end');
    expect(Number(time.getAttribute('x'))).toBeLessThan(380);
  });

  it('leaves out the time when the next fire is close', () => {
    inSvg(wouldBe({ gapNextPx: 20 }));
    expect(screen.queryByTestId('scheduler-wouldbe-time-tide_refresh-1')).not.toBeInTheDocument();
  });
});

describe('RepeatingMarks', () => {
  const row = {
    jobKey: 'aurora_polling', cadence: 'every 5 min', paused: false,
    problems: [
      { at: '2026-11-03T00:10:00Z', atMs: -20, status: 'FAILED' },
      { at: '2026-11-03T01:00:00Z', atMs: 100, status: 'FAILED' },
      { at: '2026-11-03T02:00:00Z', atMs: 200, status: 'PARTIAL' },
      { at: '2026-11-03T23:00:00Z', atMs: 900, status: 'FAILED' },
    ],
  };
  const tips = [{ 'data-tip': 'a' }, { 'data-tip': 'b' }, { 'data-tip': 'c' }, { 'data-tip': 'd' }];
  const marks = (layout, extra = {}) => (
    <RepeatingMarks row={row} layout={layout} xOf={(ms) => ms} width={400} cy={50} nowMs={150} onSelect={() => {}} problemTips={tips} {...extra} />
  );

  it('paints the problem ticks last, over the hit area and the other ticks, with their own tooltip', () => {
    inSvg(marks({ shape: 'ticks', ticks: [50, 250] }));
    const group = screen.getByTestId('scheduler-day-row-aurora_polling');
    const order = [...group.children].map((n) => n.getAttribute('data-testid') ?? n.getAttribute('class'));
    expect(order).toEqual([
      'fill-transparent', 'scheduler-ticks-aurora_polling', 'scheduler-problem-aurora_polling-1', 'scheduler-problem-aurora_polling-2',
    ]);
    expect(screen.getByTestId('scheduler-problem-aurora_polling-1')).toHaveAttribute('data-tip', 'b');
    expect(screen.getByTestId('scheduler-problem-aurora_polling-2')).toHaveAttribute('class', 'fill-caution');
    expect(screen.getByTestId('scheduler-problem-aurora_polling-1')).toHaveAttribute('class', 'fill-danger');
  });

  it('leaves out a problem off the plot, and keeps one on either edge', () => {
    inSvg(marks({ shape: 'band', ticks: [] }, {
      row: { ...row, problems: [{ at: 'x', atMs: 0, status: 'FAILED' }, { at: 'y', atMs: 400, status: 'FAILED' }, { at: 'z', atMs: 401, status: 'FAILED' }] },
    }));
    expect(screen.getByTestId('scheduler-problem-aurora_polling-0')).toBeInTheDocument();
    expect(screen.getByTestId('scheduler-problem-aurora_polling-1')).toBeInTheDocument();
    expect(screen.queryByTestId('scheduler-problem-aurora_polling-2')).not.toBeInTheDocument();
  });
});

describe('the watchdog window', () => {
  const span = { jobKey: 'near', startMs: 500, deadlineMs: 600, budgetOnly: false };
  const xOf = (ms) => ms;

  it('draws no band or deadline for a window wholly past the plot, or before it', () => {
    inSvg(
      <>
        <WatchdogBand span={span} xOf={xOf} width={400} cy={50} />
        <WatchdogDeadline span={span} xOf={xOf} width={400} cy={50} />
        <WatchdogDeadline span={{ ...span, deadlineMs: -5 }} xOf={xOf} width={400} cy={50} />
      </>,
    );
    expect(screen.queryByTestId('scheduler-watchdog-near')).not.toBeInTheDocument();
    expect(screen.queryByTestId('scheduler-watchdog-deadline-near')).not.toBeInTheDocument();
  });

  it('clamps the band to the plot', () => {
    inSvg(<WatchdogBand span={{ ...span, startMs: -50, deadlineMs: 700 }} xOf={xOf} width={400} cy={50} />);
    expect(screen.getByTestId('scheduler-watchdog-near')).toHaveAttribute('x', '0');
    expect(screen.getByTestId('scheduler-watchdog-near')).toHaveAttribute('width', '400');
  });
});
