import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import CyclePanel from '../components/runs/CyclePanel.jsx';
import { formatRelativeTimeUk, formatTimestampUk } from '../utils/conversions.js';
import { cycleDetail, cycleRun, cycleBatch } from './runsFixtures.js';

const NOW = new Date('2026-10-31T16:38:00Z');
const noop = () => {};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const panel = (props = {}) => (
  <CyclePanel detail={null} loading={false} id={412} onRefresh={noop} onClose={noop} onOpenBatch={noop} {...props} />
);
const finished = (runOver = {}, over = {}) => cycleDetail({
  run: cycleRun({ status: 'COMPLETED', waitingOn: null, completedAt: '2026-10-31T16:00:00Z', ...runOver }),
  ...over,
});

describe('CyclePanel before the cycle arrives', () => {
  it('says Loading, quietly, under the cycle number and with no Refresh', () => {
    render(panel({ loading: true }));
    const state = screen.getByTestId('cycle-panel-state');
    expect(state).toHaveTextContent(/^Loading\.\.\.$/);
    expect(state.className).toBe('px-[18px] py-4 text-sm text-ink-3');
    expect(screen.getByTestId('cycle-panel-title')).toHaveTextContent(/^Cycle #412$/);
    expect(screen.queryByTestId('cycle-panel-refresh')).toBeNull();
  });

  it('words a missing cycle first, even when an error is also held', () => {
    render(panel({ notFound: true, error: 'Boom' }));
    expect(screen.getByTestId('cycle-panel-state')).toHaveTextContent(/^This cycle no longer exists\.$/);
  });

  it('shows the error in the danger colour, with a Refresh that reads again', () => {
    const onRefresh = vi.fn();
    render(panel({ error: 'Boom', onRefresh }));
    const state = screen.getByTestId('cycle-panel-state');
    expect(state).toHaveTextContent(/^Boom$/);
    expect(state.className).toBe('px-[18px] py-4 text-sm text-danger');
    fireEvent.click(screen.getByTestId('cycle-panel-refresh'));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('keeps an error quiet, and hides Refresh, while it is still loading', () => {
    render(panel({ error: 'Boom', loading: true }));
    const state = screen.getByTestId('cycle-panel-state');
    expect(state).toHaveTextContent(/^Boom$/);
    expect(state.className).toBe('px-[18px] py-4 text-sm text-ink-3');
    expect(screen.queryByTestId('cycle-panel-refresh')).toBeNull();
  });

  it('keeps the very same panel, title and close button when the cycle arrives', () => {
    const { rerender } = render(panel({ loading: true }));
    const root = screen.getByTestId('cycle-panel');
    const title = screen.getByTestId('cycle-panel-title');
    const close = screen.getByTestId('cycle-panel-close');
    title.focus();
    rerender(panel({ detail: finished() }));
    expect(screen.getByTestId('cycle-panel')).toBe(root);
    expect(screen.getByTestId('cycle-panel-title')).toBe(title);
    expect(screen.getByTestId('cycle-panel-close')).toBe(close);
    expect(title).toHaveFocus();
  });

  it('closes from its x', () => {
    const onClose = vi.fn();
    render(panel({ onClose }));
    fireEvent.click(screen.getByTestId('cycle-panel-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('CyclePanel footer', () => {
  const footer = () => screen.getByTestId('cycle-footer');

  it('shows the batch cost in pounds then dollars, and the completed time', () => {
    render(panel({ detail: finished() }));
    expect(within(footer()).getByText('Batch cost')).toBeInTheDocument();
    const cost = screen.getByTestId('cycle-cost');
    expect(cost.textContent).toBe('£0.6083$0.77');
    expect(cost.querySelector('.ml-2').textContent).toBe('$0.77');
    expect(cost.querySelector('.ml-2').className).toBe('ml-2 text-ink-3');
    expect(screen.getByTestId('cycle-completed').textContent).toBe(formatTimestampUk('2026-10-31T16:00:00Z'));
    expect([...footer().querySelectorAll('dt')].map((d) => d.textContent)).toEqual(['Batch cost', 'Completed']);
  });

  it('says "so far" for a running cycle, with a dash for a completed time it has not got', () => {
    render(panel({ detail: cycleDetail() }));
    expect(within(footer()).getByText('Batch cost so far')).toBeInTheDocument();
    expect(screen.getByTestId('cycle-completed').textContent).toBe('—');
  });

  it('shows a dash, and no dollars, for a zero cost', () => {
    render(panel({ detail: finished({}, { costMicroDollars: 0 }) }));
    expect(screen.getByTestId('cycle-cost').textContent).toBe('—');
  });

  it('shows no dollars when the pounds read as a dash for want of a rate', () => {
    render(panel({ detail: finished({}, { costGbpRate: null }) }));
    expect(screen.getByTestId('cycle-cost').textContent).toBe('—');
  });
});

describe('CyclePanel title, meta and boxes', () => {
  it('takes the list row name, then the meta under it', () => {
    render(panel({ detail: cycleDetail(), item: { name: 'Friday catch-up' } }));
    expect(screen.getByTestId('cycle-panel-title')).toHaveTextContent(/^Friday catch-up$/);
    expect(screen.getByTestId('cycle-panel-meta')).toHaveTextContent('Cycle #412 · intraday · Running · started 15:00 (1h 38m ago)');
  });

  it('names a cycle by its type without a row, and reads COMPLETED as Done', () => {
    render(panel({ detail: finished() }));
    expect(screen.getByTestId('cycle-panel-title')).toHaveTextContent(/^Afternoon refresh$/);
    expect(screen.getByTestId('cycle-panel-meta')).toHaveTextContent('· Done ·');
  });

  it('keeps Refresh in the header once loaded', () => {
    const onRefresh = vi.fn();
    render(panel({ detail: finished(), onRefresh }));
    fireEvent.click(screen.getByTestId('cycle-panel-refresh'));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('cycle-panel-refresh').textContent).toBe('Refresh');
    expect(screen.getByTestId('cycle-panel-refresh')).toHaveAttribute('type', 'button');
  });

  it('shows a later read error above the sections, and none without one', () => {
    const { rerender } = render(panel({ detail: finished() }));
    expect(screen.queryByTestId('cycle-panel-error')).toBeNull();
    rerender(panel({ detail: finished(), error: 'down' }));
    const error = screen.getByTestId('cycle-panel-error');
    expect(error).toHaveTextContent(/^down$/);
    expect(error).toBe(screen.getByTestId('cycle-panel-body').firstElementChild);
  });

  it('draws the body in order: error, waiting, phases, batches', () => {
    render(panel({ detail: cycleDetail(), error: 'down' }));
    const body = screen.getByTestId('cycle-panel-body');
    const ids = [...body.querySelectorAll('[data-testid]')].map((n) => n.getAttribute('data-testid'));
    const at = (id) => ids.indexOf(id);
    expect(at('cycle-panel-error')).toBeLessThan(at('pipeline-run-detail-waiting'));
    expect(at('pipeline-run-detail-waiting')).toBeLessThan(at('pipeline-batch-row-7'));
  });

  it('words the waiting box: the count, ids joined with "and", when sent and when checked', () => {
    const at = NOW.getTime() - 5_000;
    render(panel({ detail: cycleDetail(), fetchedAt: at }));
    const box = screen.getByTestId('pipeline-run-detail-waiting');
    expect(box.firstElementChild).toHaveTextContent('Waiting on 2 of 4 batches');
    expect(box.lastElementChild).toHaveTextContent(
      `msgbatch_01JBX…3F and msgbatch_01JBX…2D, submitted 15:03. Checked ${formatRelativeTimeUk(new Date(at).toISOString())}.`,
    );
  });

  it('separates three waiting ids with commas before the "and", and omits "Checked" without a read time', () => {
    const waiting = (id, suffix) => cycleBatch({
      id, status: 'SUBMITTED', anthropicBatchId: `msgbatch_01JBXK00000000000${suffix}`, submittedAt: null,
    });
    render(panel({ detail: cycleDetail({ batches: [waiting(1, 'AA'), waiting(2, 'BB'), waiting(3, 'CC')] }) }));
    expect(screen.getByTestId('pipeline-run-detail-waiting').lastElementChild.textContent)
      .toBe('msgbatch_01JBX…AA, msgbatch_01JBX…BB and msgbatch_01JBX…CC.');
  });

  it('falls back to the served waitingOn line when no batch is submitted', () => {
    render(panel({ detail: cycleDetail({ batches: [cycleBatch()] }) }));
    const box = screen.getByTestId('pipeline-run-detail-waiting');
    expect(box.textContent).toBe('forecast batch set (2 of 4 complete)');
  });

  it('draws no waiting box for a finished cycle, or a running one waiting on nothing', () => {
    const { rerender } = render(panel({ detail: finished({ waitingOn: 'x' }) }));
    expect(screen.queryByTestId('pipeline-run-detail-waiting')).toBeNull();
    rerender(panel({ detail: cycleDetail({ run: cycleRun({ waitingOn: null }) }) }));
    expect(screen.queryByTestId('pipeline-run-detail-waiting')).toBeNull();
  });

  it('boxes a failed cycle in coral and a degraded one in amber, with the reason', () => {
    const { rerender } = render(panel({ detail: finished({ status: 'FAILED', failureReason: 'Why' }) }));
    const failed = screen.getByTestId('pipeline-run-detail-failure');
    expect(failed.textContent).toBe('FailedWhy');
    expect(failed.className).toContain('border-danger/50 bg-danger/10');
    expect(failed.firstElementChild.className).toContain('text-danger');
    rerender(panel({ detail: finished({ status: 'DEGRADED', failureReason: 'Why' }) }));
    const degraded = screen.getByTestId('pipeline-run-detail-degraded');
    expect(degraded.textContent).toBe('DegradedWhy');
    expect(degraded.className).toContain('border-caution/50 bg-caution/10');
    rerender(panel({ detail: finished({ failureReason: 'Why' }) }));
    expect(screen.queryByTestId('pipeline-run-detail-degraded')).toBeNull();
    rerender(panel({ detail: finished({ status: 'FAILED', failureReason: null }) }));
    expect(screen.queryByTestId('pipeline-run-detail-failure')).toBeNull();
  });

  it('opens a batch through onOpenBatch, and copes with no batches at all', () => {
    const onOpenBatch = vi.fn();
    const { unmount } = render(panel({ detail: cycleDetail(), onOpenBatch }));
    fireEvent.click(screen.getByTestId('pipeline-batch-row-7'));
    expect(onOpenBatch).toHaveBeenCalledWith(9876);
    unmount();
    render(panel({ detail: cycleDetail({ batches: undefined }) }));
    expect(screen.queryByTestId('pipeline-batch-row-7')).toBeNull();
    expect(screen.getByTestId('cycle-footer')).toBeInTheDocument();
  });
});
