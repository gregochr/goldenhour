import React, { useLayoutEffect } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('../api/favouritesApi.js', () => ({ fetchFavourites: vi.fn(), setFavourite: vi.fn() }));
vi.mock('../api/areasApi.js', () => ({ fetchAreaDirectory: vi.fn(), fetchAreaOutlook: vi.fn() }));

import { fetchFavourites, setFavourite } from '../api/favouritesApi.js';
import { fetchAreaDirectory } from '../api/areasApi.js';
import { FavouritesProvider, RETRY_MS, useFavourites } from '../context/FavouritesContext.jsx';
import FavouriteToggle, { useFavouriteUpsell } from '../components/shared/FavouriteToggle.jsx';

const served = (...ids) => ({
  places: ids.map((locationId) => ({ locationId })), areas: [], locationIds: ids,
});

/** A request the test answers when it chooses. */
function deferred() {
  const held = {};
  held.promise = new Promise((resolve, reject) => Object.assign(held, { resolve, reject }));
  return held;
}

const spy = { current: null, values: [] };
function Screen() {
  const f = useFavourites();
  const upsell = useFavouriteUpsell();
  // A layout effect: it runs in the commit itself, so once the DOM shows a value this copy holds it too.
  useLayoutEffect(() => { spy.current = f; spy.values.push(f); });
  return (
    <>
      <span data-testid="status">{f.status}</span>
      <span data-testid="ids">{[...f.placeIds].join(',')}</span>
      <FavouriteToggle kind="place" id={2} name="Steel Rigg" upsell={upsell} />
    </>
  );
}

const reader = (pro = true) => <FavouritesProvider pro={pro}><Screen /></FavouritesProvider>;
const ids = () => screen.getByTestId('ids').textContent;
const toast = () => screen.queryByTestId('undo-toast-status')?.textContent ?? '';
const ready = () => waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));
const press = () => act(async () => { fireEvent.click(screen.getByTestId('favourite-toggle')); });
const answer = (held, value) => act(async () => { held.resolve(value); });
const refuse = (held) => act(async () => { held.reject(new Error('down')); });

beforeEach(() => {
  vi.clearAllMocks();
  spy.current = null;
  spy.values = [];
  fetchFavourites.mockResolvedValue(served(1));
  fetchAreaDirectory.mockResolvedValue([]);
});

describe('favourites across sign-out and another reader', () => {
  it('a save answered after sign-out and a new sign-in changes nothing for the new reader, and the queued one is never sent', async () => {
    const first = deferred();
    setFavourite.mockReturnValueOnce(first.promise);
    const before = render(reader());
    await ready();
    await press();
    act(() => { void spy.current.setStar('place', 3, 'Craster', true); });
    before.unmount();
    fetchFavourites.mockResolvedValue(served(9));
    render(reader());
    await ready();
    fetchFavourites.mockClear();
    await answer(first, served(1, 2));
    expect(ids()).toBe('9');
    expect(toast()).toBe('');
    expect(setFavourite).toHaveBeenCalledTimes(1);
    expect(fetchFavourites).not.toHaveBeenCalled();
  });

  it('a save refused after the new sign-in neither re-reads nor announces, and the new list stands', async () => {
    const first = deferred();
    setFavourite.mockReturnValueOnce(first.promise);
    const before = render(reader());
    await ready();
    await press();
    before.unmount();
    render(reader());
    await ready();
    fetchFavourites.mockClear();
    await refuse(first);
    expect(ids()).toBe('1');
    expect(toast()).toBe('');
    expect(fetchFavourites).not.toHaveBeenCalled();
  });

  it('a save answered after the reader class flipped is not applied or announced when it flips back', async () => {
    const first = deferred();
    setFavourite.mockReturnValueOnce(first.promise);
    const view = render(reader());
    await ready();
    await press();
    view.rerender(reader(false));
    await answer(first, served(1, 7));
    view.rerender(reader());
    await ready();
    expect(ids()).toBe('1,2');
    expect(toast()).toBe('');
  });

  it('a re-read that lands after sign-out changes nothing', async () => {
    const held = deferred();
    setFavourite.mockRejectedValueOnce(new Error('down'));
    const view = render(reader());
    await ready();
    fetchFavourites.mockReturnValueOnce(held.promise);
    await press();
    view.rerender(reader(false));
    await answer(held, served(8));
    view.rerender(reader());
    await ready();
    expect(ids()).toBe('1');
  });

  it('a retry waiting when the reader class flips is dropped, so the old timer asks for nothing', async () => {
    vi.useFakeTimers();
    try {
      fetchFavourites.mockRejectedValueOnce(new Error('down')).mockReturnValue(new Promise(() => {}));
      const view = render(reader());
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      view.rerender(reader(false));
      view.rerender(reader());
      await act(async () => { await vi.advanceTimersByTimeAsync(RETRY_MS * 4); });
      expect(fetchFavourites).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('favourites: quick presses and late answers', () => {
  it('two presses on one star before an answer send on then off, and only the second is announced', async () => {
    const first = deferred();
    const second = deferred();
    setFavourite.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(reader());
    await ready();
    await press();
    await press();
    expect(ids()).toBe('1');
    await answer(first, served(1, 2));
    expect(ids()).toBe('1');
    expect(toast()).toBe('');
    await answer(second, served(1));
    expect(setFavourite.mock.calls).toEqual([['place', 2, true], ['place', 2, false]]);
    expect(toast()).toBe('Removed the bookmark from Steel Rigg.');
  });

  it('a refusal with a later save still out reverts only itself and waits to re-read', async () => {
    const first = deferred();
    const second = deferred();
    setFavourite.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(reader());
    await ready();
    await press();
    act(() => { void spy.current.setStar('place', 3, 'Craster', true); });
    fetchFavourites.mockClear();
    await refuse(first);
    expect(ids()).toBe('1,3');
    expect(fetchFavourites).not.toHaveBeenCalled();
    await refuse(second);
    expect(ids()).toBe('1');
    expect(fetchFavourites).toHaveBeenCalledTimes(1);
  });

  it('a re-read overtaken by a newer press is ignored, both while it is out and once it is answered', async () => {
    const reread = deferred();
    const save = deferred();
    setFavourite.mockRejectedValueOnce(new Error('down')).mockReturnValueOnce(save.promise);
    render(reader());
    await ready();
    fetchFavourites.mockReturnValueOnce(reread.promise);
    await press();
    await press();
    await answer(reread, served(8));
    expect(ids()).toBe('1,2');
    await answer(save, served(1, 2));
    expect(ids()).toBe('1,2');
  });

  it('a re-read overtaken by a press that has already been answered is ignored too', async () => {
    const reread = deferred();
    setFavourite.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(served(1, 2));
    render(reader());
    await ready();
    fetchFavourites.mockReturnValueOnce(reread.promise);
    await press();
    await press();
    await answer(reread, served(8));
    expect(ids()).toBe('1,2');
  });

  it('Undone hands focus back to the control first pressed, not to the Undo button that has gone', async () => {
    const back = deferred();
    setFavourite.mockResolvedValueOnce(served(1, 2)).mockReturnValueOnce(back.promise);
    render(reader());
    await ready();
    const toggle = screen.getByTestId('favourite-toggle');
    toggle.focus();
    await press();
    const undo = screen.getByTestId('undo-toast-undo');
    undo.focus();
    await act(async () => { fireEvent.click(undo); });
    const other = document.body.appendChild(document.createElement('button'));
    other.focus();
    await answer(back, served(1));
    expect(toast()).toBe('Undone.');
    other.focus();
    await act(async () => { fireEvent.click(screen.getByTestId('undo-toast-dismiss')); });
    expect(toggle).toHaveFocus();
    other.remove();
  });
});

describe('favourites: the directory retry', () => {
  it('a retry waiting when the last area goes is dropped, so the next one starts from the shortest wait', async () => {
    vi.useFakeTimers();
    try {
      const withArea = { places: [], areas: [{ areaId: 4 }], locationIds: [] };
      fetchFavourites.mockResolvedValue(withArea);
      fetchAreaDirectory.mockRejectedValue(new Error('down'));
      setFavourite.mockResolvedValueOnce(served()).mockResolvedValueOnce(withArea);
      render(reader());
      const later = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      await later(0);
      await act(async () => { await spy.current.setStar('area', 4, 'Wall', false); });
      await later(RETRY_MS + 10);
      await act(async () => { await spy.current.setStar('area', 4, 'Wall', true); });
      expect(fetchAreaDirectory).toHaveBeenCalledTimes(2);
      await later(RETRY_MS + 10);
      expect(fetchAreaDirectory).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('favourites: identity across renders', () => {
  it('a new child or a dismissed toast leaves the value alone, and the two doors never change', async () => {
    setFavourite.mockResolvedValue(served(1, 2));
    const view = render(reader());
    await ready();
    const loaded = spy.current;
    view.rerender(reader());
    expect(spy.current).toBe(loaded);
    await press();
    const saved = spy.current;
    await act(async () => { fireEvent.click(screen.getByTestId('undo-toast-dismiss')); });
    view.rerender(reader());
    expect(spy.current).toBe(saved);
    expect(saved).not.toBe(loaded);
    spy.values.forEach((value) => {
      expect(value.setStar).toBe(loaded.setStar);
      expect(value.registerWatchHome).toBe(loaded.registerWatchHome);
    });
  });
});

describe('a favourite change that was never sent', () => {
  it('leaves nothing counted as unanswered, so the next session still re-reads after a refused change', async () => {
    const first = deferred();
    setFavourite.mockReturnValueOnce(first.promise);
    const view = render(reader());
    await ready();
    await press();
    act(() => { void spy.current.setStar('place', 3, 'Craster', true); });
    view.rerender(reader(false));
    view.rerender(reader());
    await answer(first, served(1, 2));

    const next = deferred();
    setFavourite.mockReturnValueOnce(next.promise);
    fetchFavourites.mockClear().mockResolvedValue(served(7));
    act(() => { void spy.current.setStar('place', 4, 'Bamburgh', true); });
    await refuse(next);
    await waitFor(() => expect(ids()).toBe('7'));
    expect(fetchFavourites).toHaveBeenCalledTimes(1);
    expect(setFavourite).toHaveBeenCalledTimes(2);
  });
});
