import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import {
  task, completeEvent, createFeeds, NO_FAILURES, TWO_FAILURES,
} from './runProgressFixtures.js';

vi.mock('../api/runProgressApi', () => ({ subscribeToRunProgress: vi.fn() }));

import { subscribeToRunProgress } from '../api/runProgressApi';
import RunProgressPanel from '../components/RunProgressPanel.jsx';

let feed;
const send = (name, data, id = 7) => act(() => { feed.feeds[id][name](data); });
const counts = () => screen.getByTestId('run-progress-panel').children[2];
const bar = () => screen.getByTestId('run-progress-panel').children[1];
const header = () => screen.getByTestId('run-progress-panel').children[0];
const rows = () => screen.queryAllByTestId('run-progress-row').map((r) => r.textContent);

const summary = (over = {}) => ({
  jobRunId: 7, phase: 'FULL_EVALUATION', total: 10, completed: 4, failed: 1, skipped: 1, triaged: 1, inProgress: 2,
  elapsedMs: 12345, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  feed = createFeeds();
  subscribeToRunProgress.mockImplementation(feed.subscribe);
});

describe('RunProgressPanel header and figures', () => {
  it('starts at nothing: no phase, 0.0s, 0/0, an empty bar and no counts', () => {
    render(<RunProgressPanel jobRunId={7} />);
    const region = screen.getByRole('region', { name: 'Run progress' });
    expect(header().firstElementChild.textContent).toBe('Run Progress ');
    expect(header().lastElementChild.textContent).toBe('0.0s | 0/0');
    expect(bar().children).toHaveLength(0);
    expect(counts().textContent).toBe('');
    expect(region.className).toBe('card space-y-3');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByTestId('run-progress-dismiss')).toBeNull();
    expect(screen.queryByTestId('run-progress-expired')).toBeNull();
  });

  it('words a live summary: phase without underscores, seconds to a tenth, finished over total', () => {
    render(<RunProgressPanel jobRunId={7} />);
    send('onSummary', summary());
    expect(header().firstElementChild.textContent).toBe('Run Progress (FULL EVALUATION)');
    expect(header().lastElementChild.textContent).toBe('12.3s | 7/10');
    expect([...counts().children].map((s) => [s.textContent, s.className])).toEqual([
      ['4 complete', 'text-ok'], ['2 in progress', 'text-tide'], ['1 pending', 'text-ink-3'],
      ['1 triaged', 'text-ink-2'], ['1 failed', 'text-danger'], ['1 skipped', 'text-ink-3'],
    ]);
  });

  it('sizes the five bar segments as shares of the total, in order', () => {
    render(<RunProgressPanel jobRunId={7} />);
    send('onSummary', summary({ completed: 3, inProgress: 2, failed: 1, skipped: 1, triaged: 1, total: 10 }));
    expect([...bar().children].map((s) => [s.className, s.style.width])).toEqual([
      ['bg-ok h-full', '30%'], ['bg-tide h-full', '20%'], ['bg-danger h-full', '10%'],
      ['bg-edge h-full', '10%'], ['bg-ink-4 h-full', '10%'],
    ]);
  });

  it('sizes each share unrounded, from its own count', () => {
    render(<RunProgressPanel jobRunId={7} />);
    send('onSummary', summary({ total: 7, completed: 1, inProgress: 0, failed: 2, skipped: 3, triaged: 1 }));
    const widths = [...bar().children].map((s) => [s.className, parseFloat(s.style.width)]);
    expect(widths).toEqual([
      ['bg-ok h-full', expect.closeTo(100 / 7, 4)], ['bg-danger h-full', expect.closeTo(200 / 7, 4)],
      ['bg-edge h-full', expect.closeTo(300 / 7, 4)], ['bg-ink-4 h-full', expect.closeTo(100 / 7, 4)],
    ]);
  });

  it('replaces every underscore of a phase', () => {
    render(<RunProgressPanel jobRunId={7} />);
    send('onSummary', summary({ phase: 'A_B_C' }));
    expect(header().firstElementChild.textContent).toBe('Run Progress (A B C)');
  });

  it('draws no segment or count that is zero', () => {
    render(<RunProgressPanel jobRunId={7} />);
    send('onSummary', summary({ completed: 10, inProgress: 0, failed: 0, skipped: 0, triaged: 0 }));
    expect(bar().children).toHaveLength(1);
    expect(counts().textContent).toBe('10 complete');
  });

  it('shows the duration once complete, else the elapsed time, and hides 0/0 only then', () => {
    render(<RunProgressPanel jobRunId={7} />);
    send('onComplete', { ...completeEvent(7, TWO_FAILURES, { durationMs: 2150 }), elapsedMs: 9000 });
    expect(header().lastElementChild.textContent).toMatch(/^2\.1s \| 3\/3$|^2\.2s \| 3\/3$/);
    expect(screen.getByTestId('run-progress-status').className).toBe('text-ink-2');
  });

  it('falls back to the elapsed time when a completion carries no duration', () => {
    render(<RunProgressPanel jobRunId={7} />);
    send('onComplete', { ...completeEvent(7, []), durationMs: 0, elapsedMs: 9100, status: 'FAILED', reason: 'Why' });
    expect(header().lastElementChild.textContent).toBe('9.1s');
    expect(screen.getByRole('alert').textContent).toBe('Why');
    expect(screen.getByRole('alert').className).toBe('text-xs text-danger');
  });
});

describe('RunProgressPanel task rows', () => {
  it('groups by place then date then event, whatever order they arrive in', () => {
    render(<RunProgressPanel jobRunId={7} />);
    const t = (key, place, date, type) => ({ ...task(key, place, 'PENDING'), targetDate: date, targetType: type });
    send('onTask', t('d', 'B', '2026-10-02', 'SUNSET'));
    send('onTask', t('c', 'A', '2026-10-03', 'SUNRISE'));
    send('onTask', t('b', 'A', '2026-10-02', 'SUNSET'));
    send('onTask', t('a', 'A', '2026-10-02', 'SUNRISE'));
    expect(rows()).toEqual([
      'A2026-10-02SUNRISEPending', 'A2026-10-02SUNSETPending', 'A2026-10-03SUNRISEPending', 'B2026-10-02SUNSETPending',
    ]);
    const list = screen.getByTestId('run-progress-panel').children[3];
    expect(list.className).toBe('max-h-64 overflow-y-auto divide-y divide-line/30');
    expect(list.children).toHaveLength(2);
    expect(list.children[0].children).toHaveLength(3);
  });

  it('never moves a finished row back, but lets one finished state replace another', () => {
    render(<RunProgressPanel jobRunId={7} />);
    send('onTask', task('a', 'A', 'COMPLETE'));
    send('onTask', task('a', 'A', 'PENDING'));
    expect(rows()[0]).toContain('Complete');
    send('onTask', task('a', 'A', 'FAILED'));
    expect(rows()[0]).toContain('Failed');
  });

  it('holds a triaged row against a late update', () => {
    render(<RunProgressPanel jobRunId={7} />);
    send('onTask', task('a', 'A', 'TRIAGED'));
    send('onTask', task('a', 'A', 'PENDING'));
    expect(rows()[0]).toContain('Triaged');
  });

  it('keeps the same row node as its task moves on', () => {
    render(<RunProgressPanel jobRunId={7} />);
    send('onTask', task('a', 'A', 'PENDING'));
    const row = screen.getByTestId('run-progress-row');
    send('onTask', task('a', 'A', 'EVALUATING'));
    expect(screen.getByTestId('run-progress-row')).toBe(row);
  });
});

describe('RunProgressPanel completion, expiry, error and unmount', () => {
  it('sets the panel up before telling the parent, and tells it in order', () => {
    const calls = [];
    render(
      <RunProgressPanel
        jobRunId={7}
        onComplete={(d) => calls.push(['complete', d.status])}
        onAutoClear={() => calls.push(['clear'])}
      />,
    );
    send('onComplete', completeEvent(7, NO_FAILURES));
    expect(calls).toEqual([['complete', 'COMPLETE'], ['clear']]);
  });

  it('does not clear a run that needs attention', () => {
    const onAutoClear = vi.fn();
    render(<RunProgressPanel jobRunId={7} onAutoClear={onAutoClear} />);
    send('onComplete', completeEvent(7, TWO_FAILURES));
    expect(onAutoClear).not.toHaveBeenCalled();
  });

  it('copes with the parent unmounting it from onAutoClear', () => {
    const Parent = () => {
      const [shown, setShown] = useState(true);
      return shown ? <RunProgressPanel jobRunId={7} onAutoClear={() => setShown(false)} /> : <p>gone</p>;
    };
    render(<Parent />);
    send('onComplete', completeEvent(7, NO_FAILURES));
    expect(screen.getByText('gone')).toBeInTheDocument();
    send('onTask', task('a', 'A', 'COMPLETE'));
    send('onSummary', summary());
    send('onExpired');
    expect(screen.getByText('gone')).toBeInTheDocument();
  });

  it('ignores updates and summaries that follow completion', () => {
    render(<RunProgressPanel jobRunId={7} />);
    send('onTask', task('a', 'A', 'COMPLETE'));
    send('onComplete', completeEvent(7, TWO_FAILURES));
    send('onTask', task('z', 'Z', 'PENDING'));
    send('onSummary', summary({ total: 99 }));
    expect(rows()).toHaveLength(1);
    expect(header().lastElementChild.textContent).toContain('/3');
  });

  it('keeps counting and listing after a connection error, which shows nothing', () => {
    render(<RunProgressPanel jobRunId={7} />);
    const before = screen.getByTestId('run-progress-panel').innerHTML;
    send('onError', new Error('boom'));
    expect(screen.getByTestId('run-progress-panel').innerHTML).toBe(before);
    send('onTask', task('a', 'A', 'COMPLETE'));
    expect(rows()).toHaveLength(1);
  });

  it('says an expired run is gone and offers Dismiss, keeping what it has', () => {
    const onDismiss = vi.fn();
    render(<RunProgressPanel jobRunId={7} onDismiss={onDismiss} />);
    send('onTask', task('a', 'A', 'PENDING'));
    send('onExpired');
    const line = screen.getByTestId('run-progress-expired');
    expect(line.textContent).toBe("This run's progress is no longer available.");
    expect(line.className).toBe('text-xs text-ink-2');
    expect(rows()).toHaveLength(1);
    const dismiss = screen.getByTestId('run-progress-dismiss');
    expect(dismiss.textContent).toBe('Dismiss run progress');
    expect(dismiss).toHaveAttribute('type', 'button');
    expect(dismiss.className).toBe('btn-secondary text-xs');
    fireEvent.click(dismiss);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('offers no Dismiss without a handler', () => {
    render(<RunProgressPanel jobRunId={7} />);
    send('onExpired');
    expect(screen.queryByTestId('run-progress-dismiss')).toBeNull();
  });

  it('closes the stream on unmount and reopens it only for a new run id', () => {
    const close = vi.fn();
    subscribeToRunProgress.mockImplementation((...args) => { feed.subscribe(...args); return close; });
    const { rerender, unmount } = render(<RunProgressPanel jobRunId={7} onComplete={() => {}} />);
    rerender(<RunProgressPanel jobRunId={7} onComplete={() => {}} />);
    expect(subscribeToRunProgress).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    rerender(<RunProgressPanel jobRunId={8} />);
    expect(close).toHaveBeenCalledTimes(1);
    expect(feed.subscriptions).toEqual([7, 8]);
    unmount();
    expect(close).toHaveBeenCalledTimes(2);
  });

  it('calls the newest callbacks, not the ones it first had', () => {
    const [old, fresh, oldClear, freshClear] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    const { rerender } = render(<RunProgressPanel jobRunId={7} onComplete={old} onAutoClear={oldClear} />);
    rerender(<RunProgressPanel jobRunId={7} onComplete={fresh} onAutoClear={freshClear} />);
    send('onComplete', completeEvent(7, NO_FAILURES));
    expect(old).not.toHaveBeenCalled();
    expect(oldClear).not.toHaveBeenCalled();
    expect(fresh).toHaveBeenCalledTimes(1);
    expect(freshClear).toHaveBeenCalledTimes(1);
  });

  it('has the callbacks in place before it opens the stream, so an answer at once still reaches them', () => {
    const onComplete = vi.fn();
    subscribeToRunProgress.mockImplementation((...args) => {
      const close = feed.subscribe(...args);
      feed.feeds[7].onComplete(completeEvent(7, TWO_FAILURES));
      return close;
    });
    render(<RunProgressPanel jobRunId={7} onComplete={onComplete} />);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('completes with no callbacks at all', () => {
    render(<RunProgressPanel jobRunId={7} />);
    send('onComplete', completeEvent(7, NO_FAILURES));
    expect(screen.getByTestId('run-progress-status').textContent).toBe('(Complete)');
  });
});
