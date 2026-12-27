import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import ShellYourPlaces from '../components/shell/ShellYourPlaces.jsx';
import { RESERVE_CAP_MS, YOUR_PLACES_HEIGHT_KEY } from '../hooks/useYourPlacesReserve.js';
import { clearSwrCache, readSwrCache, writeSwrCache } from '../utils/swrCache.js';
import { FavouritesContext } from '../context/FavouritesContext.jsx';
import { favouritesValue } from './favouritesKit.jsx';

const row = vi.hoisted(() => ({ content: null }));
vi.mock('../components/YourPlacesRow.jsx', () => ({ default: () => row.content }));

/** A ResizeObserver the test fires by hand (jsdom lays nothing out). */
let observers;
class HandObserver {
  constructor(callback) { this.callback = callback; this.live = false; observers.push(this); }

  observe() { this.live = true; }

  disconnect() { this.live = false; }
}
const resize = () => act(() => { observers.filter((o) => o.live).forEach((o) => o.callback()); });

/** The slot's measured height and whether it is displayed. */
let layout;
const slot = () => screen.getByTestId('your-places-slot');
const kept = () => readSwrCache(YOUR_PLACES_HEIGHT_KEY);
const remember = (h, w = window.innerWidth) => writeSwrCache(YOUR_PLACES_HEIGHT_KEY, { w, h });

const WAITING = {
  phase: 'waiting', settingsPending: false, status: 'ready', places: [], areas: [], bookmarkedAreas: [], spots: [],
};
const fn = () => vi.fn();

function mount(over = {}) {
  const shared = {
    hasMapDoor: false, openYourPlace: fn(), openPlaceOnMap: fn(), areaOpenerRef: { current: null }, setAreaSheet: fn(),
  };
  const element = (input) => (
    <FavouritesContext.Provider value={favouritesValue(input)}>
      <ShellYourPlaces {...shared} phase={input.phase} settingsPending={input.settingsPending} spots={input.spots} />
    </FavouritesContext.Provider>
  );
  let input = { ...WAITING, ...over };
  const view = render(element(input));
  return {
    change: (next) => { input = { ...input, ...next }; view.rerender(element(input)); },
    unmount: view.unmount,
  };
}

beforeEach(() => {
  localStorage.clear();
  observers = [];
  row.content = null;
  layout = { height: 44, shown: true };
  vi.stubGlobal('ResizeObserver', HandObserver);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => layout.height);
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(() => (layout.shown ? [{}] : []));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the height held for Your places', () => {
  it('holds nothing on a first visit, or at another width', () => {
    mount().unmount();
    remember(44, window.innerWidth + 1);
    mount();

    expect(slot()).not.toHaveAttribute('data-held');
    expect(slot().style.minHeight).toBe('');
  });

  it.each([
    ['This week to be drawn', {}, { phase: 'drawn' }],
    ['the settings', { phase: 'drawn', settingsPending: true }, { settingsPending: false }],
    ['the favourites', { phase: 'drawn', status: 'loading' }, { status: 'ready' }],
    ['a bookmarked place\'s places', { phase: 'drawn', places: [1] }, { spots: [{ id: 1 }] }],
    ['a bookmarked area\'s name', { phase: 'drawn', areas: [3], spots: [{ id: 1 }] }, { bookmarkedAreas: [{ id: 3 }] }],
  ])('holds the remembered height until %s, then releases it', (_, waiting, answered) => {
    remember(44);
    const view = mount(waiting);
    expect(slot()).toHaveAttribute('data-held');
    expect(slot().style.minHeight).toBe('44px');

    view.change(answered);

    expect(slot()).not.toHaveAttribute('data-held');
    expect(slot().style.minHeight).toBe('');
  });

  it('keeps holding when the favourites answer before the places, and does not take the hold back once released', () => {
    remember(44);
    const view = mount({ phase: 'drawn', status: 'loading' });

    view.change({ status: 'ready', places: [1] });
    expect(slot().style.minHeight).toBe('44px');
    view.change({ spots: [{ id: 1 }] });
    view.change({ settingsPending: true });

    expect(slot().style.minHeight).toBe('');
  });

  it('lets go at the cap, counted from the drawing, when an answer never comes', () => {
    vi.useFakeTimers();
    remember(44);
    const view = mount({ settingsPending: true });
    act(() => { vi.advanceTimersByTime(RESERVE_CAP_MS * 2); });
    expect(slot().style.minHeight).toBe('44px');

    view.change({ phase: 'drawn' });
    act(() => { vi.advanceTimersByTime(RESERVE_CAP_MS - 1); });
    expect(slot().style.minHeight).toBe('44px');
    act(() => { vi.advanceTimersByTime(1); });

    expect(slot().style.minHeight).toBe('');
    resize();
    expect(kept()).toStrictEqual({ w: window.innerWidth, h: 44 });
  });

  it('saves the drawn height once settled, and only when it changes', () => {
    row.content = <section>Your places</section>;
    mount({ phase: 'drawn' });
    layout.height = 116;
    resize();
    expect(kept()).toStrictEqual({ w: window.innerWidth, h: 116 });

    const write = vi.spyOn(Storage.prototype, 'setItem');
    resize();
    expect(write).not.toHaveBeenCalled();
  });

  it('forgets the height when the section draws nothing', () => {
    remember(44);
    mount({ phase: 'drawn' });
    layout.height = 0;
    resize();

    expect(kept()).toStrictEqual({ w: window.innerWidth, h: 0 });
  });

  it.each([
    ['the screen is not displayed', () => { layout.shown = false; }],
    ['the Lite hint\'s upsell is open', () => { row.content = <div className="wf-pro-upsell-door" />; }],
  ])('keeps what it had while %s', (_, arrange) => {
    remember(44);
    arrange();
    layout.height = 200;
    mount({ phase: 'drawn' });
    resize();

    expect(kept()).toStrictEqual({ w: window.innerWidth, h: 44 });
  });

  it('is swept with the rest of the cache at sign-out, and leaves no observer behind', () => {
    const view = mount({ phase: 'drawn' });
    resize();
    view.unmount();
    clearSwrCache();

    expect(kept()).toBeNull();
    expect(observers.filter((o) => o.live)).toHaveLength(0);
  });
});
