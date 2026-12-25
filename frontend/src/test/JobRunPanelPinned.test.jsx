import { useEffect } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';

vi.mock('../api/metricsApi', () => ({
  getApiCalls: vi.fn(),
  getBatchSummary: vi.fn(),
  getDispositionBreakdown: vi.fn(),
}));

import { getApiCalls, getBatchSummary, getDispositionBreakdown } from '../api/metricsApi';
import JobRunPanel from '../components/runs/JobRunPanel.jsx';
import { batchInfo, jobDetail } from './runsFixtures.js';

const noop = () => {};
/** Runs {@code fn} on mount only. */
const useEffectOnce = (fn) => useEffect(() => { fn(); }, [fn]);
const empty = { data: { totalCount: 0, countsByDisposition: {}, entries: [] } };
const some = { data: { totalCount: 3, countsByDisposition: { EVALUATED: 3 }, entries: [] } };

/** A mobile-width answer for useIsMobile, restored after each test. */
const realMatchMedia = window.matchMedia;
const setMobile = (matches) => {
  window.matchMedia = () => ({ matches, addEventListener: noop, removeEventListener: noop });
};

beforeEach(() => {
  vi.clearAllMocks();
  setMobile(false);
  getBatchSummary.mockResolvedValue({ data: null });
  getApiCalls.mockResolvedValue({ data: [] });
  getDispositionBreakdown.mockResolvedValue(empty);
});
afterEach(() => { window.matchMedia = realMatchMedia; });

const panel = (props = {}) => <JobRunPanel detail={null} loading={false} onClose={noop} {...props} />;
const bare = (runOver = {}, top = {}) => jobDetail({
  runType: 'TIDE', locationsProcessed: 0, succeeded: 0, completedAt: null, minTargetDate: null, maxTargetDate: null,
  evaluationModel: null, appVersion: null, notes: null, activeStrategies: null, batchSummary: null, ...runOver,
}, top);
const settle = () => act(async () => { await Promise.resolve(); });

describe('JobRunPanel before the run arrives', () => {
  it('says Loading quietly under "Job run", keeping an error quiet while loading', () => {
    render(panel({ loading: true, error: 'Boom' }));
    const state = screen.getByTestId('job-run-panel-state');
    expect(state).toHaveTextContent(/^Boom$/);
    expect(state.className).toBe('px-[18px] py-4 text-sm text-ink-3');
    expect(screen.getByTestId('job-run-panel-title')).toHaveTextContent(/^Job run$/);
  });

  it('shows a settled error in the danger colour, and a missing run first', () => {
    const { rerender } = render(panel({ error: 'Boom' }));
    expect(screen.getByTestId('job-run-panel-state').className).toBe('px-[18px] py-4 text-sm text-danger');
    rerender(panel({ error: 'Boom', notFound: true }));
    expect(screen.getByTestId('job-run-panel-state')).toHaveTextContent(/^This job run no longer exists\.$/);
  });

  it('asks for no calls and no dispositions until the run arrives', () => {
    render(panel({ loading: true }));
    expect(getApiCalls).not.toHaveBeenCalled();
    expect(getDispositionBreakdown).not.toHaveBeenCalled();
  });

  it('closes from its x', () => {
    const onClose = vi.fn();
    render(panel({ onClose }));
    fireEvent.click(screen.getByTestId('job-run-panel-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('JobRunPanel back row and node identity', () => {
  it('keeps the same panel, title and back button when the run arrives', async () => {
    const onBack = vi.fn();
    const { rerender } = render(panel({ loading: true, backLabel: 'Cycle #412', onBack }));
    const root = screen.getByTestId('job-run-panel');
    const title = screen.getByTestId('job-run-panel-title');
    const back = screen.getByTestId('job-run-back');
    back.focus();
    rerender(panel({ detail: bare(), backLabel: 'Cycle #412', onBack }));
    await settle();
    expect(screen.getByTestId('job-run-panel')).toBe(root);
    expect(screen.getByTestId('job-run-panel-title')).toBe(title);
    expect(screen.getByTestId('job-run-back')).toBe(back);
    expect(back).toHaveFocus();
  });

  it('words the back row with a decorative chevron, above the panel, and goes back', () => {
    const onBack = vi.fn();
    const { container } = render(panel({ backLabel: 'Cycle #412', onBack }));
    const back = screen.getByTestId('job-run-back');
    expect(back.textContent).toBe('‹Cycle #412');
    expect(back.querySelector('[aria-hidden="true"]').textContent).toBe('‹');
    expect(back).toHaveAttribute('type', 'button');
    expect(container.firstChild).toBe(back);
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('draws no back row without both a label and a handler, or on a phone', () => {
    const { rerender } = render(panel({ backLabel: 'Cycle #412' }));
    expect(screen.queryByTestId('job-run-back')).toBeNull();
    rerender(panel({ onBack: noop }));
    expect(screen.queryByTestId('job-run-back')).toBeNull();
  });

  it('draws no back row on a phone, where the layout carries it', () => {
    setMobile(true);
    render(panel({ backLabel: 'Cycle #412', onBack: noop }));
    expect(screen.queryByTestId('job-run-back')).toBeNull();
  });

  it('follows a width change of the screen', () => {
    let listener;
    window.matchMedia = () => ({
      matches: false,
      addEventListener: (_, fn) => { listener = fn; },
      removeEventListener: noop,
    });
    render(panel({ backLabel: 'Cycle #412', onBack: noop }));
    act(() => listener({ matches: true }));
    expect(screen.queryByTestId('job-run-back')).toBeNull();
  });
});

describe('JobRunPanel title and meta', () => {
  it('uses the batch id, mid-truncated, in the mono title style', async () => {
    render(panel({ detail: bare({}, { batch: batchInfo() }) }));
    await settle();
    const title = screen.getByTestId('job-run-panel-title');
    expect(title).toHaveTextContent('msgbatch_01JBX…Q7');
    expect(title.className).toContain('tabular-nums text-[18px]');
  });

  it('falls back from the name to the run type, then to "Job run"', async () => {
    const { rerender } = render(panel({ detail: bare({}, { name: 'Named' }) }));
    expect(screen.getByTestId('job-run-panel-title')).toHaveTextContent(/^Named$/);
    expect(screen.getByTestId('job-run-panel-title').className).toContain('text-[22px]');
    rerender(panel({ detail: bare({}, { name: null }) }));
    expect(screen.getByTestId('job-run-panel-title')).toHaveTextContent(/^TIDE$/);
    rerender(panel({ detail: bare({ runType: null }, { name: null }) }));
    expect(screen.getByTestId('job-run-panel-title')).toHaveTextContent(/^Job run$/);
    await settle();
  });

  it('writes the meta as group, job number, status and the clock span, dropping what is absent', async () => {
    const run = { startedAt: '2026-10-31T15:00:00Z', completedAt: '2026-10-31T15:05:00Z' };
    const { rerender } = render(panel({ detail: bare(run, { group: 'TIDE' }) }));
    expect(screen.getByTestId('job-run-meta').textContent).toMatch(/job run #\d+ · Done · 15:00 → 15:05$/);
    rerender(panel({ detail: bare({ startedAt: '2026-10-31T15:00:00Z' }, { group: null }) }));
    expect(screen.getByTestId('job-run-meta').textContent).toMatch(/^job run #\d+ · Done · 15:00$/);
    await settle();
  });
});

describe('JobRunPanel scope', () => {
  it('draws a batch status as a dot with its own words', async () => {
    render(panel({ detail: bare({}, { batch: batchInfo({ status: 'SUBMITTED' }) }) }));
    await settle();
    const cell = screen.getByTestId('job-run-batch-status');
    expect(cell).toHaveTextContent(/^Submitted$/);
    expect(cell.querySelector('.bg-tide')).not.toBeNull();
    expect(cell.innerHTML).toContain('shadow-[0_0_0_3px');
  });

  it('adds a Strategies row last, a JFDI tag in amber and the others in the quiet ink', async () => {
    render(panel({ detail: bare({ activeStrategies: 'EVALUATE_ALL,OTHER', locationsProcessed: 3 }) }));
    await settle();
    const scope = screen.getByTestId('job-run-scope');
    expect([...scope.querySelectorAll('dt')].map((d) => d.textContent)).toEqual(['Locations', 'Strategies']);
    const jfdi = screen.getByTestId('job-run-strategy-EVALUATE_ALL');
    expect(jfdi.textContent).toBe('JFDI');
    expect(jfdi.className).toBe('rounded-sm border px-1.5 py-px tabular-nums text-meta border-caution/60 text-caution');
    expect(screen.getByTestId('job-run-strategy-OTHER').className).toContain('border-edge text-ink-2');
    expect(screen.getByTestId('job-run-strategies').firstElementChild.className).toBe('flex flex-wrap gap-1');
  });

  it('draws no Scope section when there is nothing to list', async () => {
    render(panel({ detail: bare() }));
    await settle();
    expect(screen.queryByTestId('job-run-scope')).toBeNull();
    expect(screen.queryByTestId('job-run-strategies')).toBeNull();
  });
});

describe('JobRunPanel progress and note', () => {
  it('words the progress note by whether the live panel is here', async () => {
    const { rerender } = render(panel({ detail: bare(), isActiveRun: true }));
    const note = screen.getByTestId('job-run-progress-note');
    expect(note).toHaveTextContent('Following this run live in the progress panel on the Runs list.');
    expect(within(note).getByRole('heading').textContent).toBe('Progress');
    rerender(panel({ detail: bare(), isActiveRun: true, progress: <span>live panel</span> }));
    expect(screen.getByTestId('job-run-progress-note')).toBe(note);
    expect(note).toHaveTextContent('Following this run live below.');
    expect(within(note).getByText('live panel').parentElement.className).toBe('mt-3');
    await settle();
  });

  it('keeps the live panel mounted while the run it follows stays active', async () => {
    const mounts = vi.fn();
    const Probe = () => { useEffectOnce(mounts); return <span>probe</span>; };
    const { rerender } = render(panel({ detail: bare(), isActiveRun: true, progress: <Probe /> }));
    rerender(panel({ detail: bare({ succeeded: 1 }), isActiveRun: true, progress: <Probe /> }));
    await settle();
    expect(mounts).toHaveBeenCalledTimes(1);
  });

  it('draws no note and no progress when neither applies', async () => {
    render(panel({ detail: bare(), progress: <span>live panel</span> }));
    await settle();
    expect(screen.queryByTestId('job-run-progress-note')).toBeNull();
    expect(screen.queryByText('live panel')).toBeNull();
    expect(screen.queryByTestId('job-run-note')).toBeNull();
  });

  it('tints the served note by its tone, with the run status dot beside it', async () => {
    render(panel({ detail: bare({}, { note: 'Careful', noteTone: 'WARN', status: 'PARTIAL' }) }));
    await settle();
    const note = screen.getByTestId('job-run-note');
    expect(note.textContent).toBe('PartialCareful');
    expect(note.firstElementChild.className).toBe('flex items-center gap-2 text-ctl text-caution');
    expect(note.querySelector('.bg-caution')).not.toBeNull();
    expect(note.querySelector('.min-w-0').className).toContain('[overflow-wrap:anywhere]');
  });
});

describe('JobRunPanel calls, order and the empty line', () => {
  it('draws the sections in order: progress, note, scope, dispositions, calls', async () => {
    getDispositionBreakdown.mockResolvedValue(some);
    getApiCalls.mockResolvedValue({ data: [{
      id: 1, service: 'ANTHROPIC', durationMs: 1, succeeded: false, statusCode: 500, errorType: 'x', targetDate: '2026-01-01',
      targetType: 'SUNSET', evaluationModel: 'HAIKU', costMicroDollars: 1,
    }] });
    render(panel({ detail: bare({ locationsProcessed: 2 }, { note: 'n' }), isActiveRun: true }));
    await settle();
    const ids = [...screen.getByTestId('job-run-panel-body').querySelectorAll('[data-testid]')]
      .map((n) => n.getAttribute('data-testid'));
    const order = ['job-run-progress-note', 'job-run-note', 'job-run-scope', 'disposition-breakdown', 'job-run-evaluations',
      'job-run-calls', 'job-run-diagnostics'].filter((id) => ids.includes(id));
    expect(order.length).toBeGreaterThanOrEqual(6);
    expect(order.map((id) => ids.indexOf(id))).toEqual([...order.map((id) => ids.indexOf(id))].sort((a, b) => a - b));
  });

  it('reloads the calls when the status, completion time or counts move, and not otherwise', async () => {
    const run = { id: 5, runType: 'TIDE' };
    const { rerender } = render(panel({ detail: bare(run) }));
    await settle();
    expect(getApiCalls).toHaveBeenCalledTimes(1);
    rerender(panel({ detail: bare({ ...run, notes: 'changed' }) }));
    await settle();
    expect(getApiCalls).toHaveBeenCalledTimes(1);
    const moves = [
      bare(run, { status: 'FAILED' }),
      bare({ ...run, completedAt: '2026-10-31T15:05:00Z' }, { status: 'FAILED' }),
      bare({ ...run, completedAt: '2026-10-31T15:05:00Z', succeeded: 1 }, { status: 'FAILED' }),
      bare({ ...run, completedAt: '2026-10-31T15:05:00Z', succeeded: 1, failed: 2 }, { status: 'FAILED' }),
    ];
    for (const [i, detail] of moves.entries()) {
      rerender(panel({ detail }));
      await settle();
      expect(getApiCalls).toHaveBeenCalledTimes(i + 2);
    }
    expect(getApiCalls).toHaveBeenLastCalledWith(5);
  });

  it('asks for the batch summary for a batch run only', async () => {
    render(panel({ detail: bare({ id: 6, runType: 'SCHEDULED_BATCH' }) }));
    await settle();
    expect(getBatchSummary).toHaveBeenCalledWith(6);
  });

  it('passes the run exchange rate to the calls section', async () => {
    getApiCalls.mockResolvedValue({ data: [{
      id: 1, service: 'ANTHROPIC', durationMs: 1000, succeeded: true, costMicroDollars: 1_000_000,
    }] });
    render(panel({ detail: bare({ exchangeRateGbpPerUsd: 0.5 }) }));
    await settle();
    expect(screen.getByTestId('job-run-calls')).toHaveTextContent('£0.50');
  });

  it('says nothing is available only when every source is empty and settled', async () => {
    const { rerender } = render(panel({ detail: bare() }));
    expect(screen.queryByTestId('job-run-no-detail')).toBeNull();
    await settle();
    expect(screen.getByTestId('job-run-no-detail').textContent).toBe('No detail available');
    rerender(panel({ detail: bare(), isActiveRun: true }));
    expect(screen.queryByTestId('job-run-no-detail')).toBeNull();
    rerender(panel({ detail: bare({ locationsProcessed: 2 }) }));
    await settle();
    expect(screen.queryByTestId('job-run-no-detail')).toBeNull();
  });

  it('does not say it when dispositions exist, calls exist, a batch summary exists or the calls failed', async () => {
    getDispositionBreakdown.mockResolvedValue(some);
    const a = render(panel({ detail: bare() }));
    await settle();
    expect(screen.queryByTestId('job-run-no-detail')).toBeNull();
    a.unmount();
    getDispositionBreakdown.mockResolvedValue(empty);
    getApiCalls.mockResolvedValue({ data: [{ id: 1, service: 'OPEN_METEO', succeeded: true }] });
    const b = render(panel({ detail: bare() }));
    await settle();
    expect(screen.queryByTestId('job-run-no-detail')).toBeNull();
    b.unmount();
    getApiCalls.mockResolvedValue({ data: [] });
    getBatchSummary.mockResolvedValue({ data: { totalInputTokens: 1 } });
    const c = render(panel({ detail: bare({ runType: 'SCHEDULED_BATCH' }) }));
    await settle();
    expect(screen.queryByTestId('job-run-no-detail')).toBeNull();
    c.unmount();
    getBatchSummary.mockResolvedValue({ data: null });
    getApiCalls.mockRejectedValue(new Error('x'));
    render(panel({ detail: bare() }));
    await settle();
    expect(screen.queryByTestId('job-run-no-detail')).toBeNull();
  });

  it('does not count another run\'s disposition total as this run\'s', async () => {
    const { rerender } = render(panel({ detail: bare({ id: 1 }) }));
    await settle();
    expect(screen.getByTestId('job-run-no-detail')).toBeInTheDocument();
    getDispositionBreakdown.mockReturnValue(new Promise(() => {}));
    rerender(panel({ detail: bare({ id: 2 }) }));
    await settle();
    expect(screen.queryByTestId('job-run-no-detail')).toBeNull();
  });
});
