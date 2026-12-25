import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';

vi.mock('../api/metricsApi', () => ({ getDispositionBreakdown: vi.fn() }));

import { getDispositionBreakdown } from '../api/metricsApi';
import DispositionBreakdown from '../components/DispositionBreakdown.jsx';

const entry = (n, disposition = 'SKIPPED_TRIAGED', over = {}) => ({
  locationName: `Loc${n}`, evaluationDate: '2026-05-26', eventType: 'SUNSET', disposition, detail: null, ...over,
});
const response = (counts, entries, total = Object.values(counts).reduce((a, b) => a + b, 0)) => ({
  data: { totalCount: total, countsByDisposition: counts, entries },
});
const two = response(
  { EVALUATED: 1, SKIPPED_TRIAGED: 5 },
  [entry(0, 'EVALUATED'), ...[1, 2, 3, 4, 5].map((n) => entry(n))],
);
const settle = () => act(async () => { await Promise.resolve(); });
const open = (key) => fireEvent.click(screen.getByTestId(`disposition-row-${key}`).querySelector('button'));

beforeEach(() => vi.clearAllMocks());

describe('DispositionBreakdown rows and bar', () => {
  it('draws the section, the bar and the rows with their exact swatches', async () => {
    getDispositionBreakdown.mockResolvedValue(two);
    render(<DispositionBreakdown jobRunId={1} />);
    await settle();
    const section = screen.getByTestId('disposition-breakdown');
    expect(within(section).getByRole('heading').textContent).toBe('Dispositions');
    expect(screen.getByTestId('disposition-summary').textContent).toBe('6 candidates');
    const segments = [...screen.getByTestId('disposition-bar').children];
    expect(segments.map((s) => s.className)).toEqual([
      'h-full min-w-1 grow-(--n) basis-0 bg-ok', 'h-full min-w-1 grow-(--n) basis-0 bg-caution',
    ]);
    expect(segments.map((s) => s.getAttribute('style'))).toEqual(['--n: 1;', '--n: 5;']);
    const row = screen.getByTestId('disposition-row-SKIPPED_TRIAGED');
    expect(row.className).toBe('border-b border-line/60 text-ctl last:border-b-0');
    const swatch = row.querySelector('button > span');
    expect(swatch.className).toBe('size-2 shrink-0 rounded-[2px] bg-caution');
    expect(swatch).toHaveAttribute('aria-hidden', 'true');
    expect(row.querySelector('button')).toHaveAttribute('type', 'button');
  });

  it('turns the chevron with the row and reopening starts short again', async () => {
    getDispositionBreakdown.mockResolvedValue(two);
    render(<DispositionBreakdown jobRunId={1} />);
    await settle();
    const chevron = () => screen.getByTestId('disposition-row-SKIPPED_TRIAGED').querySelector('button > :last-child');
    const closed = chevron().outerHTML;
    open('SKIPPED_TRIAGED');
    expect(chevron().outerHTML).not.toBe(closed);
    fireEvent.click(screen.getByTestId('disposition-more-SKIPPED_TRIAGED'));
    open('SKIPPED_TRIAGED');
    expect(chevron().outerHTML).toBe(closed);
    open('SKIPPED_TRIAGED');
    expect(screen.getAllByTestId('disposition-entry')).toHaveLength(3);
    fireEvent.click(screen.getByTestId('disposition-more-SKIPPED_TRIAGED'));
    open('EVALUATED');
    open('SKIPPED_TRIAGED');
    expect(screen.getAllByTestId('disposition-entry')).toHaveLength(3);
  });

  it('makes only the first revealed entry focusable and leaves it focused', async () => {
    getDispositionBreakdown.mockResolvedValue(two);
    render(<DispositionBreakdown jobRunId={1} />);
    await settle();
    open('SKIPPED_TRIAGED');
    const before = screen.getAllByTestId('disposition-entry');
    expect(before.map((e) => e.getAttribute('tabindex'))).toEqual([null, null, null]);
    fireEvent.click(screen.getByTestId('disposition-more-SKIPPED_TRIAGED'));
    const after = screen.getAllByTestId('disposition-entry');
    expect(after.map((e) => e.getAttribute('tabindex'))).toEqual([null, null, null, '-1', null]);
    expect(after[3]).toHaveFocus();
    expect(after[3].className).toBe('min-w-0 break-words focus:outline-hidden');
  });

  it('does not take focus back when the parent re-renders after "+{n} more"', async () => {
    getDispositionBreakdown.mockResolvedValue(two);
    const { rerender } = render(<DispositionBreakdown jobRunId={1} onLoaded={() => {}} />);
    await settle();
    open('SKIPPED_TRIAGED');
    fireEvent.click(screen.getByTestId('disposition-more-SKIPPED_TRIAGED'));
    const button = screen.getByTestId('disposition-row-SKIPPED_TRIAGED').querySelector('button');
    button.focus();
    rerender(<DispositionBreakdown jobRunId={1} onLoaded={() => {}} />);
    expect(button).toHaveFocus();
  });

  it('focuses without scrolling', async () => {
    getDispositionBreakdown.mockResolvedValue(two);
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    render(<DispositionBreakdown jobRunId={1} />);
    await settle();
    open('SKIPPED_TRIAGED');
    focus.mockClear();
    fireEvent.click(screen.getByTestId('disposition-more-SKIPPED_TRIAGED'));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    focus.mockRestore();
  });

  it('keeps the same row and button nodes as a row opens and as the parent re-renders', async () => {
    getDispositionBreakdown.mockResolvedValue(two);
    const { rerender } = render(<DispositionBreakdown jobRunId={1} />);
    await settle();
    const button = screen.getByTestId('disposition-row-SKIPPED_TRIAGED').querySelector('button');
    button.focus();
    fireEvent.click(button);
    rerender(<DispositionBreakdown jobRunId={1} onLoaded={() => {}} />);
    expect(screen.getByTestId('disposition-row-SKIPPED_TRIAGED').querySelector('button')).toBe(button);
    expect(button).toHaveFocus();
  });

  it('writes each entry as place, day and lower-case event, with its detail under it', async () => {
    getDispositionBreakdown.mockResolvedValue(response(
      { SKIPPED_TRIAGED: 1 }, [entry(1, 'SKIPPED_TRIAGED', { detail: 'Heavy' })],
    ));
    render(<DispositionBreakdown jobRunId={1} />);
    await settle();
    open('SKIPPED_TRIAGED');
    const [only] = screen.getAllByTestId('disposition-entry');
    expect(only.textContent).toBe('Loc1 · Tue 26 May · sunsetHeavy');
    expect(screen.getByTestId('disposition-detail').className).toBe('mt-0.5 text-xs text-ink-3');
    expect(screen.getByTestId('disposition-entries-SKIPPED_TRIAGED').className).toBe('space-y-2 pb-2.5 pl-[18px]');
  });

  it('counts a category the server lists with no entries, with no list to show', async () => {
    getDispositionBreakdown.mockResolvedValue(response({ SKIPPED_CACHED: 2 }, []));
    render(<DispositionBreakdown jobRunId={1} />);
    await settle();
    open('SKIPPED_CACHED');
    expect(screen.queryAllByTestId('disposition-entry')).toHaveLength(0);
    expect(screen.queryByTestId('disposition-more-SKIPPED_CACHED')).toBeNull();
  });
});

describe('DispositionBreakdown loading', () => {
  it('asks once per run id, and again when the id changes but not for a new callback', async () => {
    getDispositionBreakdown.mockResolvedValue(two);
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<DispositionBreakdown jobRunId={1} onLoaded={first} />);
    await settle();
    rerender(<DispositionBreakdown jobRunId={1} onLoaded={second} />);
    await settle();
    expect(getDispositionBreakdown).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    rerender(<DispositionBreakdown jobRunId={2} onLoaded={second} />);
    await settle();
    expect(getDispositionBreakdown.mock.calls).toEqual([[1], [2]]);
    expect(second).toHaveBeenCalledWith(6);
    expect(first).toHaveBeenCalledTimes(1);
  });

  it('drops the answer for a run id that has moved on', async () => {
    let resolveOld;
    getDispositionBreakdown
      .mockReturnValueOnce(new Promise((r) => { resolveOld = r; }))
      .mockResolvedValue(response({ EVALUATED: 1 }, []));
    const onLoaded = vi.fn();
    const { rerender } = render(<DispositionBreakdown jobRunId={1} onLoaded={onLoaded} />);
    rerender(<DispositionBreakdown jobRunId={2} onLoaded={onLoaded} />);
    await settle();
    await act(async () => { resolveOld(two); });
    expect(screen.getByTestId('disposition-summary').textContent).toBe('1 candidate');
    expect(onLoaded.mock.calls).toEqual([[1]]);
  });

  it('reports 0 for an answer with no total, and draws nothing', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: null });
    const onLoaded = vi.fn();
    const { container } = render(<DispositionBreakdown jobRunId={1} onLoaded={onLoaded} />);
    await settle();
    expect(onLoaded).toHaveBeenCalledWith(0);
    expect(container.firstChild).toBeNull();
  });

  it('stays silent on a failure with no message, without reporting', async () => {
    getDispositionBreakdown.mockRejectedValue({});
    const onLoaded = vi.fn();
    const { container } = render(<DispositionBreakdown jobRunId={1} onLoaded={onLoaded} />);
    await settle();
    expect(onLoaded).not.toHaveBeenCalled();
    expect(container.firstChild).toBeNull();
  });
});
