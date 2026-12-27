import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import useFurtherAheadShellState from '../hooks/useFurtherAheadShellState.js';

/**
 * The screen's own state around Further ahead (shell-app-split-plan.md W4a): the pending focus request and its two
 * doors, the way back to This week, and the opened quiet days.
 */
afterEach(() => {
  delete Element.prototype.scrollIntoView;
  vi.restoreAllMocks();
});

describe('useFurtherAheadShellState: the focus request', () => {
  it('starts with none, numbers each request, and a second press is a new one', () => {
    const { result } = renderHook(() => useFurtherAheadShellState());
    expect(result.current.comingUpFocus).toBeNull();
    act(() => result.current.requestFurtherAheadFocus());
    expect(result.current.comingUpFocus).toEqual({ seq: 1 });
    act(() => result.current.requestFurtherAheadFocus());
    expect(result.current.comingUpFocus).toEqual({ seq: 2 });
  });

  it('is cleared when answered, keeps counting after, and sends focus to the section heading', () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(
      <section><h2 id="wf-further-ahead-h" tabIndex={-1}>Further ahead</h2></section>,
    );
    const { result } = renderHook(() => useFurtherAheadShellState());
    act(() => result.current.requestFurtherAheadFocus());
    act(() => result.current.handleComingUpFocusHandled());
    expect(result.current.comingUpFocus).toBeNull();
    expect(screen.getByRole('heading', { name: 'Further ahead' })).toHaveFocus();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
    act(() => result.current.requestFurtherAheadFocus());
    expect(result.current.comingUpFocus).toEqual({ seq: 2 });
  });

  it('answers quietly when the heading is not on the page', () => {
    const { result } = renderHook(() => useFurtherAheadShellState());
    act(() => result.current.requestFurtherAheadFocus());
    act(() => result.current.handleComingUpFocusHandled());
    expect(result.current.comingUpFocus).toBeNull();
  });
});

describe('useFurtherAheadShellState: the way back to This week', () => {
  const week = (above) => render(
    <>
      {above}
      <section><h2 id="wf-this-week-h" tabIndex={-1}>This week</h2></section>
    </>,
  );

  it('scrolls Your places into place, and only it, then focuses the heading without a second scroll', () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function scroll(options) { scrolled(this.dataset.testid, options); };
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    week(<div data-testid="your-places">Your places</div>);
    const { result } = renderHook(() => useFurtherAheadShellState());
    result.current.scrollToThisWeek();
    expect(scrolled.mock.calls).toEqual([['your-places', { block: 'start' }]]);
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    expect(screen.getByRole('heading', { name: 'This week' })).toHaveFocus();
  });

  it('takes the hint when Your places is absent', () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function scroll() { scrolled(this.dataset.testid); };
    week(<div data-testid="your-places-hint">Hint</div>);
    renderHook(() => useFurtherAheadShellState()).result.current.scrollToThisWeek();
    expect(scrolled.mock.calls).toEqual([['your-places-hint']]);
    expect(screen.getByRole('heading', { name: 'This week' })).toHaveFocus();
  });

  it('with neither, scrolls the This week section itself and focuses its heading', () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function scroll(options) { scrolled(this.tagName, options); };
    week(null);
    renderHook(() => useFurtherAheadShellState()).result.current.scrollToThisWeek();
    expect(scrolled.mock.calls).toEqual([['SECTION', { block: 'start' }]]);
    expect(screen.getByRole('heading', { name: 'This week' })).toHaveFocus();
  });

  it('copes with a browser that cannot scroll an element, and with a heading that is not on the page', () => {
    week(<div data-testid="your-places">Your places</div>);
    renderHook(() => useFurtherAheadShellState()).result.current.scrollToThisWeek();
    expect(screen.getByRole('heading', { name: 'This week' })).toHaveFocus();
    cleanup();
    render(<div data-testid="your-places-hint">Hint</div>);
    expect(() => renderHook(() => useFurtherAheadShellState()).result.current.scrollToThisWeek()).not.toThrow();
  });

  it('does nothing when the heading is not on the page', () => {
    expect(() => renderHook(() => useFurtherAheadShellState()).result.current.scrollToThisWeek()).not.toThrow();
  });
});

describe('useFurtherAheadShellState: quiet days', () => {
  it('starts empty, opens a day, opens another, and folds the first again', () => {
    const { result } = renderHook(() => useFurtherAheadShellState());
    expect([...result.current.openQuietDays]).toEqual([]);
    act(() => result.current.toggleQuietDay('2026-08-10'));
    expect([...result.current.openQuietDays]).toEqual(['2026-08-10']);
    act(() => result.current.toggleQuietDay('2026-08-11'));
    expect([...result.current.openQuietDays]).toEqual(['2026-08-10', '2026-08-11']);
    act(() => result.current.toggleQuietDay('2026-08-10'));
    expect([...result.current.openQuietDays]).toEqual(['2026-08-11']);
  });

  it('applies two toggles in one batch to each other\'s result, and never mutates the set it replaces', () => {
    const { result } = renderHook(() => useFurtherAheadShellState());
    const before = result.current.openQuietDays;
    act(() => {
      result.current.toggleQuietDay('2026-08-10');
      result.current.toggleQuietDay('2026-08-11');
    });
    expect([...result.current.openQuietDays]).toEqual(['2026-08-10', '2026-08-11']);
    expect(before.size).toBe(0);
  });

  it('hands out one toggle for the life of the screen', () => {
    const { result, rerender } = renderHook(() => useFurtherAheadShellState());
    const first = result.current.toggleQuietDay;
    act(() => result.current.toggleQuietDay('2026-08-10'));
    rerender();
    expect(result.current.toggleQuietDay).toBe(first);
  });
});
