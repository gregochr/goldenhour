/**
 * The focus moves the Further ahead section owes (`components/useFurtherAheadFocus.js`): the heading observer, the
 * focus owed after a Stop watching or a Watch change, the chip that vanishes under focus, a retry and the shell's focus
 * request. Driven through a harness that draws the same attributes the real section does.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import useFurtherAheadFocus from '../components/useFurtherAheadFocus.js';

const ALL = { id: 'all' };
const COASTAL = { id: 'coastal' };

function Harness({
  visibleChips = [ALL, COASTAL], rows = [], status = 'ready', favourites, onRetry = () => {}, onHeadingSeen,
  focusRequest = null, onFocusHandled, showRetry = false, withHeading = true, alwaysAll = false,
}) {
  const rowOrder = rows.map((row) => ({ kind: row.kind, id: row.id }));
  const {
    setHeadingNode, allChipRef, retryRef, onChipFocus, onChipBlur, handleRetry, oweFocus, stopUnlisted,
  } = useFurtherAheadFocus({
    visibleChips, rowOrder, favourites, status, onRetry, onHeadingSeen, focusRequest, onFocusHandled,
  });
  return (
    <div>
      {withHeading && <h2 ref={setHeadingNode} tabIndex={-1} data-testid="heading">Heading</h2>}
      {alwaysAll && (
        <button
          type="button"
          ref={allChipRef}
          data-testid="chip-all"
          onFocus={() => onChipFocus('all')}
          onBlur={() => onChipBlur('all')}
        >
          all
        </button>
      )}
      {visibleChips.map((chip) => (
        <button
          key={chip.id}
          type="button"
          ref={chip.id === 'all' ? allChipRef : undefined}
          data-testid={`chip-${chip.id}`}
          onFocus={() => onChipFocus(chip.id)}
          onBlur={() => onChipBlur(chip.id)}
        >
          {chip.id}
        </button>
      ))}
      {showRetry && <button type="button" ref={retryRef} data-testid="retry" onClick={() => handleRetry()}>retry</button>}
      {rows.map((row) => (row.kind === 'entry' ? (
        <div key={row.id} data-entry-id={row.id}>
          <button type="button" data-testid="coming-up-row">{row.id}</button>
          <button type="button" data-testid="watch-in-row" onClick={() => oweFocus({ watchedEntryId: row.id })}>w</button>
        </div>
      ) : (
        <div key={row.id} data-watch-key={row.id}>
          <button
            type="button"
            data-testid="watching-unlisted-stop"
            onClick={() => stopUnlisted({ key: row.id, name: `Name of ${row.id}` })}
          >
            stop {row.id}
          </button>
        </div>
      )))}
    </div>
  );
}

const favourites = () => ({ setStar: vi.fn(() => Promise.resolve(true)) });
const ENTRY_A = { kind: 'entry', id: 'a' };
const UNLISTED_K1 = { kind: 'unlisted', id: 'k1' };
const UNLISTED_K2 = { kind: 'unlisted', id: 'k2' };
const ENTRY_B = { kind: 'entry', id: 'b' };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the heading observer', () => {
  let observers;
  beforeEach(() => {
    observers = [];
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb) { this.cb = cb; this.observed = []; this.disconnected = false; observers.push(this); }

      observe(node) { this.observed.push(node); }

      disconnect() { this.disconnected = true; }
    });
  });

  it('watches the heading and tells the shell when it is on screen', () => {
    const onHeadingSeen = vi.fn();
    render(<Harness favourites={favourites()} onHeadingSeen={onHeadingSeen} />);
    expect(observers).toHaveLength(1);
    expect(observers[0].observed).toEqual([screen.getByTestId('heading')]);
    act(() => observers[0].cb([{ isIntersecting: false }]));
    expect(onHeadingSeen).not.toHaveBeenCalled();
    act(() => observers[0].cb([{ isIntersecting: false }, { isIntersecting: true }]));
    expect(onHeadingSeen).toHaveBeenCalledTimes(1);
    act(() => observers[0].cb([{ isIntersecting: true }]));
    expect(onHeadingSeen).toHaveBeenCalledTimes(2);
  });

  it('disconnects when the section goes', () => {
    const { unmount } = render(<Harness favourites={favourites()} onHeadingSeen={vi.fn()} />);
    expect(observers[0].disconnected).toBe(false);
    unmount();
    expect(observers[0].disconnected).toBe(true);
  });

  it('observes nothing when no one is listening', () => {
    render(<Harness favourites={favourites()} />);
    expect(observers).toHaveLength(0);
  });

  it('never tells the shell in a browser that cannot observe', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    const onHeadingSeen = vi.fn();
    render(<Harness favourites={favourites()} onHeadingSeen={onHeadingSeen} />);
    expect(onHeadingSeen).not.toHaveBeenCalled();
  });
});

describe('Stop watching', () => {
  it('stops the watch by key and name, owing focus to the next row', () => {
    const fav = favourites();
    render(<Harness favourites={fav} rows={[UNLISTED_K1, ENTRY_B]} />);
    fireEvent.click(screen.getByTestId('watching-unlisted-stop'));
    expect(fav.setStar).toHaveBeenCalledExactlyOnceWith('date', 'k1', 'Name of k1', false);
  });

  it('moves focus to the next entry row once the stopped row is gone', () => {
    const { rerender } = render(<Harness favourites={favourites()} rows={[UNLISTED_K1, ENTRY_B]} />);
    fireEvent.click(screen.getByTestId('watching-unlisted-stop'));
    expect(document.activeElement).toBe(document.body);
    rerender(<Harness favourites={favourites()} rows={[ENTRY_B]} />);
    expect(document.activeElement).toBe(screen.getByTestId('coming-up-row'));
  });

  it('moves focus to the next unlisted row Stop button', () => {
    const { rerender } = render(<Harness favourites={favourites()} rows={[UNLISTED_K1, UNLISTED_K2]} />);
    fireEvent.click(screen.getAllByTestId('watching-unlisted-stop')[0]);
    rerender(<Harness favourites={favourites()} rows={[UNLISTED_K2]} />);
    expect(document.activeElement).toBe(screen.getByTestId('watching-unlisted-stop'));
  });

  it('moves focus to the heading when the stopped row was the last', () => {
    const { rerender } = render(<Harness favourites={favourites()} rows={[ENTRY_A, UNLISTED_K1]} />);
    fireEvent.click(screen.getByTestId('watching-unlisted-stop'));
    rerender(<Harness favourites={favourites()} rows={[ENTRY_A]} />);
    expect(document.activeElement).toBe(screen.getByTestId('heading'));
  });

  it('moves focus to the heading when the next row has vanished with the stopped one', () => {
    const { rerender } = render(<Harness favourites={favourites()} rows={[UNLISTED_K1, ENTRY_B]} />);
    fireEvent.click(screen.getByTestId('watching-unlisted-stop'));
    rerender(<Harness favourites={favourites()} rows={[]} />);
    expect(document.activeElement).toBe(screen.getByTestId('heading'));
  });

  it('answers the press only once the removed row is really gone', () => {
    const { rerender } = render(<Harness favourites={favourites()} rows={[UNLISTED_K1, ENTRY_B]} />);
    fireEvent.click(screen.getByTestId('watching-unlisted-stop'));
    rerender(<Harness favourites={favourites()} rows={[UNLISTED_K1, ENTRY_B]} />);
    expect(document.activeElement).toBe(document.body);
    rerender(<Harness favourites={favourites()} rows={[ENTRY_B]} />);
    expect(document.activeElement).toBe(screen.getByTestId('coming-up-row'));
  });

  it('owes focus for 1500 ms and no longer', () => {
    const { rerender } = render(<Harness favourites={favourites()} rows={[UNLISTED_K1, ENTRY_B]} />);
    fireEvent.click(screen.getByTestId('watching-unlisted-stop'));
    act(() => { vi.advanceTimersByTime(1499); });
    rerender(<Harness favourites={favourites()} rows={[ENTRY_B]} />);
    expect(document.activeElement).toBe(screen.getByTestId('coming-up-row'));
  });

  it('forgets the owed focus at 1500 ms', () => {
    const { rerender } = render(<Harness favourites={favourites()} rows={[UNLISTED_K1, ENTRY_B]} />);
    fireEvent.click(screen.getByTestId('watching-unlisted-stop'));
    act(() => { vi.advanceTimersByTime(1500); });
    rerender(<Harness favourites={favourites()} rows={[ENTRY_B]} />);
    expect(document.activeElement).toBe(document.body);
  });

  it('does not clear a newer owed focus when an older timer fires', () => {
    const { rerender } = render(<Harness favourites={favourites()} rows={[UNLISTED_K1, UNLISTED_K2, ENTRY_B]} />);
    fireEvent.click(screen.getAllByTestId('watching-unlisted-stop')[0]);
    act(() => { vi.advanceTimersByTime(1000); });
    fireEvent.click(screen.getAllByTestId('watching-unlisted-stop')[1]);
    act(() => { vi.advanceTimersByTime(600); });
    rerender(<Harness favourites={favourites()} rows={[UNLISTED_K1, ENTRY_B]} />);
    expect(document.activeElement).toBe(screen.getByTestId('coming-up-row'));
  });
});

describe('a Watch change', () => {
  it('leaves focus alone while the entry row is still drawn', () => {
    render(<Harness favourites={favourites()} rows={[ENTRY_A]} />);
    const row = screen.getByTestId('coming-up-row');
    act(() => row.focus());
    fireEvent.click(screen.getByTestId('watch-in-row'));
    expect(document.activeElement).toBe(row);
  });

  it('hands focus to the heading when the row went and focus fell to the body', () => {
    const { rerender } = render(<Harness favourites={favourites()} rows={[ENTRY_A]} />);
    fireEvent.click(screen.getByTestId('watch-in-row'));
    act(() => document.activeElement?.blur());
    rerender(<Harness favourites={favourites()} rows={[]} />);
    expect(document.activeElement).toBe(screen.getByTestId('heading'));
  });

  it('leaves focus where the reader put it when the row went but focus is elsewhere', () => {
    const { rerender } = render(<Harness favourites={favourites()} rows={[ENTRY_A]} />);
    fireEvent.click(screen.getByTestId('watch-in-row'));
    act(() => screen.getByTestId('chip-coastal').focus());
    rerender(<Harness favourites={favourites()} rows={[]} />);
    expect(document.activeElement).toBe(screen.getByTestId('chip-coastal'));
  });

  it('asks nothing of focus again once it has been settled', () => {
    const { rerender } = render(<Harness favourites={favourites()} rows={[ENTRY_A]} />);
    fireEvent.click(screen.getByTestId('watch-in-row'));
    rerender(<Harness favourites={favourites()} rows={[]} />);
    expect(document.activeElement).toBe(screen.getByTestId('heading'));
    act(() => screen.getByTestId('chip-coastal').focus());
    rerender(<Harness favourites={favourites()} rows={[]} status="loading" />);
    expect(document.activeElement).toBe(screen.getByTestId('chip-coastal'));
  });
});

describe('a chip that vanishes under focus', () => {
  it('hands focus to All when the focused chip is no longer drawn and focus fell to the body', () => {
    const { rerender } = render(<Harness favourites={favourites()} />);
    act(() => screen.getByTestId('chip-coastal').focus());
    rerender(<Harness favourites={favourites()} visibleChips={[ALL]} />);
    expect(document.activeElement).toBe(screen.getByTestId('chip-all'));
  });

  it('leaves focus alone when it is already somewhere real', () => {
    const { rerender } = render(<Harness favourites={favourites()} showRetry />);
    act(() => screen.getByTestId('chip-coastal').focus());
    rerender(<Harness favourites={favourites()} visibleChips={[ALL]} showRetry />);
    act(() => screen.getByTestId('retry').focus());
    rerender(<Harness favourites={favourites()} visibleChips={[ALL]} showRetry />);
    expect(document.activeElement).toBe(screen.getByTestId('retry'));
  });

  it('does nothing once the chip was blurred', () => {
    const { rerender } = render(<Harness favourites={favourites()} />);
    act(() => screen.getByTestId('chip-coastal').focus());
    act(() => screen.getByTestId('chip-coastal').blur());
    rerender(<Harness favourites={favourites()} visibleChips={[ALL]} />);
    expect(document.activeElement).toBe(document.body);
  });

  it('keeps a newer focused chip when an older chip blurs late', () => {
    const { rerender } = render(<Harness favourites={favourites()} visibleChips={[ALL, COASTAL, { id: 'air-dust' }]} />);
    act(() => screen.getByTestId('chip-coastal').focus());
    act(() => screen.getByTestId('chip-air-dust').focus());
    rerender(<Harness favourites={favourites()} visibleChips={[ALL, COASTAL]} />);
    act(() => document.activeElement?.blur());
    rerender(<Harness favourites={favourites()} visibleChips={[ALL, COASTAL]} />);
    expect(document.activeElement).toBe(document.body);
  });

  it('never moves focus for the All chip itself', () => {
    const { rerender } = render(<Harness favourites={favourites()} />);
    act(() => screen.getByTestId('chip-all').focus());
    act(() => document.activeElement.blur());
    rerender(<Harness favourites={favourites()} visibleChips={[COASTAL]} />);
    expect(document.activeElement).toBe(document.body);
  });
});

describe('focus that has nowhere to go', () => {
  it('survives a Watch change on a page with no heading', () => {
    const { rerender } = render(<Harness favourites={favourites()} rows={[ENTRY_A]} withHeading={false} />);
    fireEvent.click(screen.getByTestId('watch-in-row'));
    expect(() => rerender(<Harness favourites={favourites()} rows={[]} withHeading={false} />)).not.toThrow();
    expect(document.activeElement).toBe(document.body);
  });

  it('survives a Stop watching whose next row and heading are both gone', () => {
    const { rerender } = render(<Harness favourites={favourites()} rows={[UNLISTED_K1, UNLISTED_K2]} withHeading={false} />);
    fireEvent.click(screen.getAllByTestId('watching-unlisted-stop')[0]);
    expect(() => rerender(<Harness favourites={favourites()} rows={[]} withHeading={false} />)).not.toThrow();
    expect(document.activeElement).toBe(document.body);
  });

  it('moves to the heading when the next unlisted row went with the stopped one', () => {
    const { rerender } = render(<Harness favourites={favourites()} rows={[UNLISTED_K1, UNLISTED_K2]} />);
    fireEvent.click(screen.getAllByTestId('watching-unlisted-stop')[0]);
    rerender(<Harness favourites={favourites()} rows={[]} />);
    expect(document.activeElement).toBe(screen.getByTestId('heading'));
  });

  it('survives a vanished chip on a page with no All chip', () => {
    const { rerender } = render(<Harness favourites={favourites()} visibleChips={[COASTAL]} />);
    fireEvent.focus(screen.getByTestId('chip-coastal'));
    expect(() => rerender(<Harness favourites={favourites()} visibleChips={[]} />)).not.toThrow();
    expect(document.activeElement).toBe(document.body);
  });

  it('survives a settled retry on a page with no heading and no button', () => {
    const { rerender } = render(<Harness favourites={favourites()} status="error" showRetry withHeading={false} />);
    fireEvent.click(screen.getByTestId('retry'));
    expect(() => rerender(<Harness favourites={favourites()} status="ready" withHeading={false} />)).not.toThrow();
  });
});

describe('the chip focus bookkeeping', () => {
  it('leaves focus alone while the focused chip is still drawn', () => {
    const { rerender } = render(<Harness favourites={favourites()} />);
    fireEvent.focus(screen.getByTestId('chip-coastal'));
    rerender(<Harness favourites={favourites()} />);
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus alone when the chip vanished but the reader is already elsewhere', () => {
    const { rerender } = render(<Harness favourites={favourites()} showRetry />);
    fireEvent.focus(screen.getByTestId('chip-coastal'));
    act(() => screen.getByTestId('retry').focus());
    rerender(<Harness favourites={favourites()} visibleChips={[ALL]} showRetry />);
    expect(document.activeElement).toBe(screen.getByTestId('retry'));
  });

  it('never treats All as a vanished chip, even when All is not in the drawn list', () => {
    const { rerender } = render(<Harness favourites={favourites()} visibleChips={[COASTAL]} alwaysAll />);
    fireEvent.focus(screen.getByTestId('chip-all'));
    rerender(<Harness favourites={favourites()} visibleChips={[COASTAL]} alwaysAll status="loading" />);
    expect(document.activeElement).toBe(document.body);
  });

  it('forgets a chip only when that chip blurs', () => {
    const { rerender } = render(<Harness favourites={favourites()} visibleChips={[ALL, COASTAL, { id: 'air-dust' }]} />);
    fireEvent.focus(screen.getByTestId('chip-air-dust'));
    fireEvent.blur(screen.getByTestId('chip-coastal'));
    rerender(<Harness favourites={favourites()} visibleChips={[ALL, COASTAL]} />);
    expect(document.activeElement).toBe(screen.getByTestId('chip-all'));
  });
});

describe('Try again', () => {
  it('runs the retry the shell passed', () => {
    const onRetry = vi.fn();
    render(<Harness favourites={favourites()} status="error" onRetry={onRetry} showRetry />);
    fireEvent.click(screen.getByTestId('retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('puts focus on the heading when the retry succeeds', () => {
    const { rerender } = render(<Harness favourites={favourites()} status="error" showRetry />);
    fireEvent.click(screen.getByTestId('retry'));
    rerender(<Harness favourites={favourites()} status="loading" />);
    expect(document.activeElement).toBe(document.body);
    rerender(<Harness favourites={favourites()} status="ready" />);
    expect(document.activeElement).toBe(screen.getByTestId('heading'));
  });

  it('puts focus back on the new button when the retry fails again', () => {
    const { rerender } = render(<Harness favourites={favourites()} status="error" showRetry />);
    fireEvent.click(screen.getByTestId('retry'));
    rerender(<Harness favourites={favourites()} status="loading" />);
    rerender(<Harness favourites={favourites()} status="error" showRetry />);
    expect(document.activeElement).toBe(screen.getByTestId('retry'));
  });

  it('moves no focus for a status change nobody asked for', () => {
    const { rerender } = render(<Harness favourites={favourites()} status="loading" />);
    rerender(<Harness favourites={favourites()} status="ready" />);
    expect(document.activeElement).toBe(document.body);
  });

  it('answers a retry once, not on every later status change', () => {
    const { rerender } = render(<Harness favourites={favourites()} status="error" showRetry />);
    fireEvent.click(screen.getByTestId('retry'));
    rerender(<Harness favourites={favourites()} status="ready" />);
    act(() => document.activeElement.blur());
    rerender(<Harness favourites={favourites()} status="error" showRetry />);
    expect(document.activeElement).toBe(document.body);
  });
});

describe('the shell focus request', () => {
  it('tells the shell once per request', () => {
    const onFocusHandled = vi.fn();
    const request = { seq: 1 };
    const { rerender } = render(<Harness favourites={favourites()} focusRequest={request} onFocusHandled={onFocusHandled} />);
    expect(onFocusHandled).toHaveBeenCalledTimes(1);
    rerender(<Harness favourites={favourites()} focusRequest={{ seq: 1 }} onFocusHandled={onFocusHandled} />);
    expect(onFocusHandled).toHaveBeenCalledTimes(1);
    rerender(<Harness favourites={favourites()} focusRequest={{ seq: 2 }} onFocusHandled={onFocusHandled} />);
    expect(onFocusHandled).toHaveBeenCalledTimes(2);
  });

  it('does nothing without a request', () => {
    const onFocusHandled = vi.fn();
    render(<Harness favourites={favourites()} focusRequest={null} onFocusHandled={onFocusHandled} />);
    expect(onFocusHandled).not.toHaveBeenCalled();
  });

  it('copes with a request and no handler', () => {
    expect(() => render(<Harness favourites={favourites()} focusRequest={{ seq: 1 }} />)).not.toThrow();
  });
});
