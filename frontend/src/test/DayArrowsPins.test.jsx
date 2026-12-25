import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import DayArrows from '../components/scheduler/day/DayArrows.jsx';
import { dayFire } from './schedulerDayFixtures.js';

// The dependency arrows of the Day picture, rendered on their own: which are drawn, in what order, and why not.

const AXIS = { startMs: Date.parse('2026-11-03T00:00:00Z'), endMs: Date.parse('2026-11-04T00:00:00Z') };
const xOf = (ms) => ((ms - AXIS.startMs) / (AXIS.endMs - AXIS.startMs)) * 2400;
const scheduledRow = (jobKey, hours) => ({
  jobKey,
  fires: hours.map((h) => dayFire({ at: `2026-11-03T${h}:00:00Z`, startedAt: `2026-11-03T${h}:00:00Z`, completedAt: `2026-11-03T${h}:05:00Z` })),
});
const POLLER = {
  jobKey: 'poll', schedule: { scheduleType: 'FIXED_DELAY', delayMs: 3_600_000 }, ticks: null, paused: false,
};
const CENTRES = { a: 48, b: 72, c: 96, poll: 144 };

function draw(props) {
  return render(
    <svg>
      <DayArrows
        links={[]} rows={[]} repeatingRows={[]} rowCenters={CENTRES} xOf={xOf} axis={AXIS} width={2400}
        clock={{ nowMs: AXIS.startMs, isToday: false }} markerId="m" {...props}
      />
    </svg>,
  );
}

const ids = () => screen.queryAllByTestId(/^scheduler-arrow-/).map((node) => node.getAttribute('data-testid'));

describe('DayArrows', () => {
  const rows = [scheduledRow('a', ['01', '05']), scheduledRow('b', ['01', '05']), scheduledRow('c', ['03'])];
  rows[1].fires.forEach((fire, i) => {
    rows[1].fires[i] = dayFire({ at: `2026-11-03T0${i === 0 ? 1 : 5}:30:00Z`, startedAt: null, completedAt: null, status: 'SCHEDULED' });
  });

  it('draws in link order, then in fire order, numbering each link\'s own fires', () => {
    draw({
      rows,
      repeatingRows: [POLLER],
      links: [{ kind: 'stagger', from: 'a', to: 'b' }, { kind: 'collect', from: 'a', to: 'poll' }],
    });
    expect(ids()).toEqual([
      'scheduler-arrow-stagger-a-b-0', 'scheduler-arrow-stagger-a-b-1',
      'scheduler-arrow-collect-a-poll-0', 'scheduler-arrow-collect-a-poll-1',
    ]);
  });

  it('draws nothing from a source that has no row, or to a row with no centre', () => {
    draw({
      rows: [scheduledRow('a', ['01'])],
      repeatingRows: [POLLER],
      rowCenters: { a: 48 },
      links: [{ kind: 'collect', from: 'zz', to: 'poll' }, { kind: 'collect', from: 'a', to: 'poll' }],
    });
    expect(ids()).toEqual([]);
  });

  it('draws no stagger arrow to a job with no scheduled row in the picture', () => {
    draw({ rows: [scheduledRow('a', ['01'])], links: [{ kind: 'stagger', from: 'a', to: 'b' }] });
    expect(ids()).toEqual([]);
  });

  it('draws no collect arrow to a paused poller or to a job that is not repeating', () => {
    draw({
      rows: [scheduledRow('a', ['01']), scheduledRow('b', ['01'])],
      repeatingRows: [{ ...POLLER, paused: true }],
      links: [{ kind: 'collect', from: 'a', to: 'poll' }, { kind: 'collect', from: 'a', to: 'b' }],
    });
    expect(ids()).toEqual([]);
  });

  it('turns a touching link gold and fades the rest while a job is selected', () => {
    draw({
      rows,
      repeatingRows: [POLLER],
      selectedKey: 'c',
      links: [{ kind: 'collect', from: 'c', to: 'poll' }, { kind: 'collect', from: 'a', to: 'poll' }],
    });
    expect(screen.getByTestId('scheduler-arrow-collect-c-poll-0')).toHaveAttribute('opacity', '1');
    expect(screen.getByTestId('scheduler-arrow-collect-c-poll-0')).toHaveAttribute('marker-end', 'url(#m-ahh)');
    expect(screen.getByTestId('scheduler-arrow-collect-a-poll-0')).toHaveAttribute('opacity', '0.12');
    expect(screen.getByTestId('scheduler-arrow-collect-a-poll-0')).toHaveAttribute('data-selected', 'false');
  });

  it('draws from fires on both edges of the close-up exactly', () => {
    const axis = { startMs: Date.parse('2026-11-03T02:00:00Z'), endMs: Date.parse('2026-11-03T05:00:00Z') };
    draw({ axis, rows: [scheduledRow('a', ['02', '05'])], repeatingRows: [POLLER], links: [{ kind: 'collect', from: 'a', to: 'poll' }] });
    expect(ids()).toEqual(['scheduler-arrow-collect-a-poll-0', 'scheduler-arrow-collect-a-poll-1']);
  });

  it('fades nothing while no job is selected', () => {
    draw({ rows, repeatingRows: [POLLER], links: [{ kind: 'stagger', from: 'a', to: 'b' }, { kind: 'collect', from: 'a', to: 'poll' }] });
    expect(screen.getByTestId('scheduler-arrow-stagger-a-b-0')).toHaveAttribute('opacity', '0.8');
    expect(screen.getByTestId('scheduler-arrow-collect-a-poll-0')).toHaveAttribute('opacity', '0.55');
  });
});
