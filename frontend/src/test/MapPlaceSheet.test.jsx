/**
 * The phone's place sheet's SHELL (one-place-card-plan.md section 4), through `MapCallout`: the two views and the three
 * ways between them, the reset per place, focus on collapse, and keeping the selected marker above the sheet. The card's
 * content is `MapCallout*.test.jsx`'s.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => true }));

import MapCallout from '../components/map/MapCallout.jsx';
import MapTouchWatch from '../components/map/controllers/MapTouchWatch.jsx';
import { CAMERA_FIT_EVENT } from '../components/map/camera/cameraGeometry.js';
import { buildScoreIndex } from '../utils/locationSheet.js';

const DATE = '2026-06-15';
const EVENT = {
  id: `solar:${DATE}:SUNSET`, kind: 'solar', eventType: 'SUNSET', date: DATE, label: 'Tonight sunset', time: '21:10',
  badges: [],
};
const NEXT = { ...EVENT, id: `solar:${DATE}:SUNRISE`, eventType: 'SUNRISE', label: 'Sunrise', time: '04:30' };
/** `latLngToContainerPoint` below puts this at (130, 40): clear of any sheet that leaves 66px above it. */
import { createCardMemory } from '../utils/cardMemory.js';
import { CardMemoryContext } from '../context/CardMemoryContext.js';

const LOCATION = {
  id: 7, name: 'Bamburgh', lat: 55.6, lon: -1.7, regionName: 'North East', locationType: ['SEASCAPE'],
};
/** At (130, 600) on a 700px frame: under the sheet. */
const LOW = {
  ...LOCATION, id: 8, name: 'Seaham', lat: 50,
};

const SIZE = { x: 390, y: 700 };
let sheetHeight = 300;
let restoreHeight;
let resizeCallbacks;

function makeMap({ width = SIZE.x } = {}) {
  const handlers = new Map();
  const pane = document.createElement('div');
  pane.className = 'wf-map-tab';
  const container = document.createElement('div');
  pane.appendChild(container);
  document.body.appendChild(pane);
  Object.defineProperty(container, 'offsetWidth', { get: () => width, configurable: true });
  return {
    pane,
    container,
    pans: [],
    getContainer: () => container,
    getSize: () => SIZE,
    latLngToContainerPoint: ([lat, lng]) => ({ x: (lng + 3) * 100, y: lat > 55 ? 40 : 600 }),
    panBy(offset, options) { this.pans.push([offset, options]); },
    flyTo: vi.fn(),
    getZoom: () => 9,
    on(events, fn) { for (const e of events.split(' ')) handlers.set(e, [...(handlers.get(e) || []), fn]); },
    off(events, fn) {
      for (const e of events.split(' ')) handlers.set(e, (handlers.get(e) || []).filter((h) => h !== fn));
    },
    fire(event) { (handlers.get(event) || []).forEach((fn) => fn()); },
  };
}

beforeEach(() => {
  currentMap = makeMap();
  sheetHeight = 300;
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() { return this.classList.contains('wf-psheet') ? sheetHeight : 0; },
  });
  restoreHeight = () => {
    if (original) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', original);
    else delete HTMLElement.prototype.offsetHeight;
  };
  resizeCallbacks = [];
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback) { this.callback = callback; }

    observe(node) { resizeCallbacks.push({ node, run: this.callback }); }

    disconnect() { resizeCallbacks = resizeCallbacks.filter((c) => c.run !== this.callback); }
  });
});

afterEach(() => {
  restoreHeight();
  vi.unstubAllGlobals();
  currentMap = null;
  document.body.innerHTML = '';
});

const element = (props = {}) => (
  <MapCallout
    location={LOCATION}
    event={EVENT}
    rating={4}
    ratingKnown
    scoresKnown
    evRows={[NEXT, EVENT]}
    scoreIndex={buildScoreIndex([{
      locationName: 'Bamburgh', date: DATE, targetType: 'SUNSET', summary: 'A layered western sky.',
    }])}
    {...props}
  />
);

async function mount(props = {}) {
  let view;
  await act(async () => { view = render(element(props)); });
  return view;
}

const sheet = () => screen.getByTestId('map-callout');
const grabber = () => screen.getByTestId('map-sheet-grabber');
const more = () => screen.getByTestId('map-sheet-more');
const rest = () => screen.queryByTestId('map-sheet-rest');
const drag = (node, from, to) => {
  fireEvent.pointerDown(node, { clientY: from, pointerId: 1 });
  fireEvent.pointerUp(node, { clientY: to, pointerId: 1 });
};
const settle = () => act(async () => { await Promise.resolve(); });

describe('the two views', () => {
  it('opens on the first view, the rest unmounted, both switches saying so', async () => {
    await mount();
    expect(sheet()).toHaveAttribute('data-view', 'first');
    expect(rest()).toBeNull();
    expect(grabber()).toHaveAttribute('aria-expanded', 'false');
    expect(grabber()).toHaveAccessibleName('Full details for Bamburgh');
    expect(more()).toHaveAttribute('aria-expanded', 'false');
    expect(more()).toHaveTextContent('More about this place');
    expect(sheet()).toHaveAttribute('role', 'group');
    expect(sheet()).toHaveAccessibleName('Bamburgh, selected');
    expect(sheet()).not.toHaveAttribute('aria-modal');
  });

  it.each([['the grabber', grabber], ['"More about this place"', more]])('%s shows the rest and hides it', async (_, get) => {
    await mount();
    fireEvent.click(get());
    expect(sheet()).toHaveAttribute('data-view', 'full');
    expect(rest()).toContainElement(screen.getByTestId('map-callout-reason'));
    expect(more()).toHaveTextContent('Less about this place');
    expect(more().getAttribute('aria-controls')).toBe(rest().id);
    fireEvent.click(get());
    expect(sheet()).toHaveAttribute('data-view', 'first');
    expect(rest()).toBeNull();
  });

  it('a drag up on the grabber opens, a drag down on the head closes, and the drag\'s own click does nothing', async () => {
    await mount();
    drag(grabber(), 500, 400);
    fireEvent.click(grabber(), { detail: 1 });
    expect(sheet()).toHaveAttribute('data-view', 'full');
    drag(screen.getByTestId('map-callout-head'), 100, 220);
    expect(sheet()).toHaveAttribute('data-view', 'first');
  });

  it('ignores a wobble, a cancelled drag, and a drag that started on one of the head\'s buttons', async () => {
    await mount();
    drag(grabber(), 500, 480);
    expect(sheet()).toHaveAttribute('data-view', 'first');
    fireEvent.pointerDown(grabber(), { clientY: 500, pointerId: 1 });
    fireEvent.pointerCancel(grabber(), { pointerId: 1 });
    fireEvent.pointerUp(grabber(), { clientY: 100, pointerId: 1 });
    expect(sheet()).toHaveAttribute('data-view', 'first');
    drag(screen.getByTestId('map-callout-close'), 500, 100);
    expect(sheet()).toHaveAttribute('data-view', 'first');
    // The wobble's click is still a press.
    drag(grabber(), 500, 495);
    fireEvent.click(grabber());
    expect(sheet()).toHaveAttribute('data-view', 'full');
  });

  const tap = (node) => fireEvent.click(node, { detail: 1 });
  const enter = (node) => fireEvent.click(node, { detail: 0 });

  it('a mouse drag on the grabber does not toggle again with its own click', async () => {
    await mount();
    drag(grabber(), 500, 400);
    tap(grabber());
    expect(sheet()).toHaveAttribute('data-view', 'full');
  });

  it('a touch drag fires no click, and the next keyboard press on the grabber still works', async () => {
    await mount();
    drag(grabber(), 500, 400);
    expect(sheet()).toHaveAttribute('data-view', 'full');
    enter(grabber());
    expect(sheet()).toHaveAttribute('data-view', 'first');
  });

  it('a drag on the head leaves no click to swallow: the next press on the grabber works', async () => {
    await mount();
    drag(screen.getByTestId('map-callout-head'), 500, 400);
    expect(sheet()).toHaveAttribute('data-view', 'full');
    tap(grabber());
    expect(sheet()).toHaveAttribute('data-view', 'first');
    drag(screen.getByTestId('map-callout-head'), 500, 400);
    enter(grabber());
    expect(sheet()).toHaveAttribute('data-view', 'first');
  });

  it('keeps a why that the sky words make necessary in the first view, once, through both views', async () => {
    await mount({
      rating: 2,
      userRole: 'PRO_USER',
      scoreIndex: buildScoreIndex([{
        locationName: 'Bamburgh', date: DATE, targetType: 'SUNSET', summary: 'Low cloud hides it.', goldenHourPotential: 90,
      }]),
    });
    const why = () => screen.getByTestId('map-callout-reason');
    expect(sheet()).toHaveAttribute('data-view', 'first');
    expect(why()).toHaveTextContent('Low cloud hides it.');
    fireEvent.click(more());
    expect(rest()).not.toContainElement(why());
    expect(screen.getAllByTestId('map-callout-reason')).toHaveLength(1);
  });

  it('prints the Pro words in the first view, once, through both views', async () => {
    await mount({
      userRole: 'PRO_USER',
      scoreIndex: buildScoreIndex([{
        locationName: 'Bamburgh', date: DATE, targetType: 'SUNSET', goldenHourPotential: 90,
      }]),
    });
    const words = () => screen.getByTestId('map-callout-scores');
    expect(words()).toHaveTextContent('Golden Hour Strong');
    fireEvent.click(more());
    expect(rest()).not.toContainElement(words());
    expect(screen.getAllByTestId('map-callout-scores')).toHaveLength(1);
  });

  it('lets only the running text of the first view fade where it is cut', async () => {
    await mount({
      rating: 2,
      userRole: 'PRO_USER',
      scoreIndex: buildScoreIndex([{
        locationName: 'Bamburgh', date: DATE, targetType: 'SUNSET', summary: 'Low cloud hides it.', goldenHourPotential: 90,
      }]),
    });
    const prose = [...document.querySelectorAll('.wf-psheet-first [data-cut-prose]')];
    expect(prose.map((node) => node.textContent)).toEqual(['Golden Hour Strong', 'Low cloud hides it.']);
    expect(screen.getByTestId('map-callout-verdict').closest('[data-cut-prose]')).toBeNull();
  });

  it('keeps a Lite reader\'s Pro door out of the first view', async () => {
    await mount({ userRole: 'LITE_USER' });
    const door = () => screen.queryByTestId('map-callout-scores-door');
    expect(door()).toBeNull();
    fireEvent.click(more());
    expect(rest()).toContainElement(door());
  });

  it('moves focus from inside the rest to the grabber when it collapses', async () => {
    await mount();
    fireEvent.click(more());
    const inRest = screen.getByTestId('map-callout-reason');
    inRest.tabIndex = -1;
    inRest.focus();
    fireEvent.click(grabber());
    expect(grabber()).toHaveFocus();
  });

  it('leaves focus where it is when it was not in the rest', async () => {
    await mount();
    fireEvent.click(more());
    more().focus();
    fireEvent.click(more());
    expect(more()).toHaveFocus();
  });

  it('keeps the choice across a window step and starts over for a new place', async () => {
    const view = await mount();
    fireEvent.click(more());
    await act(async () => { view.rerender(element({ event: NEXT })); });
    expect(sheet()).toHaveAttribute('data-view', 'full');
    await act(async () => { view.rerender(element({ location: LOW })); });
    expect(sheet()).toHaveAttribute('data-view', 'first');
    expect(rest()).toBeNull();
  });
});

describe('the marker stays above the sheet', () => {
  it('leaves the map alone when the place is already clear', async () => {
    await mount();
    expect(currentMap.pans).toHaveLength(0);
  });

  it('pans once for a place the sheet would cover, by the measured height plus the peek bar', async () => {
    const onProgrammaticMove = vi.fn();
    const onSheetHeight = vi.fn();
    const view = await mount({ location: LOW, onProgrammaticMove, onSheetHeight });
    // Clear area: 26 .. 700 - (74 + 300) - 26 = 300, middle 163.
    expect(currentMap.pans).toEqual([[[0, 600 - 163], { animate: true }]]);
    expect(onProgrammaticMove).toHaveBeenCalledTimes(1);
    expect(onSheetHeight).toHaveBeenLastCalledWith(300);
    await act(async () => { view.rerender(element({ location: LOW, rating: 5 })); });
    expect(currentMap.pans).toHaveLength(1);
  });

  /** A top-chrome control whose lower edge is at {@code bottom}. */
  function addChrome(bottom) {
    const chrome = document.createElement('div');
    chrome.setAttribute('data-testid', 'wf-map-chrome-tl');
    const control = document.createElement('button');
    control.getBoundingClientRect = () => ({
      top: bottom - 44, bottom, width: 200, height: 44,
    });
    chrome.appendChild(control);
    currentMap.pane.appendChild(chrome);
  }

  // The pan's row is 600 less the middle of the clear area, from (chrome + 26) to (700 - (psh + 300) - 26).
  it.each([
    ['neither: the fallback 74px bar and no chrome (26..300)', null, null, 600 - 163],
    ['--psh alone (26..248)', '126px', null, 600 - 137],
    ['the chrome\'s lower edge alone (118..300)', null, 92, 600 - 209],
    ['both (118..248)', '126px', 92, 600 - 183],
  ])('reads the clear area from the pane: %s', async (_, psh, chromeBottom, y) => {
    if (psh) currentMap.pane.style.setProperty('--psh', psh);
    if (chromeBottom) addChrome(chromeBottom);
    await mount({ location: LOW });
    expect(currentMap.pans[0][0]).toEqual([0, y]);
  });

  describe('the top chrome growing after the pan (a warning answered late)', () => {
    /** A map that really moves when panned, so what the pan left behind can be read back. */
    function movingMap() {
      const moved = { x: 0, y: 0 };
      // The group the sheet watches is there from the start; its rows come later.
      addChrome(0);
      currentMap.latLngToContainerPoint = () => ({ x: 130 - moved.x, y: 600 - moved.y });
      currentMap.panBy = function panBy([x, y]) { moved.x += x; moved.y += y; this.pans.push([[x, y]]); };
      return moved;
    }
    const grow = async (bottom = 92) => {
      addChrome(bottom);
      await act(async () => { resizeCallbacks.forEach((c) => c.run()); });
    };

    it('moves the place to where it would have been had the chrome been there first', async () => {
      const moved = movingMap();
      await mount({ location: LOW });
      await grow();
      expect(moved.y).toBe(600 - 209);
    });

    it.each([
      ['a press on the header\'s window arrows', (arrow) => fireEvent.pointerDown(arrow)],
      ['a key on them', (arrow) => fireEvent.keyDown(arrow, { key: 'Enter' })],
    ])('leaves the map alone after %s, which is in the view but off the map', async (_how, touch) => {
      const moved = movingMap();
      const view = document.body.appendChild(document.createElement('div'));
      view.setAttribute('data-map-screen', '');
      const arrow = view.appendChild(document.createElement('button'));
      view.appendChild(currentMap.pane);
      render(<MapTouchWatch />);
      await mount({ location: LOW });
      touch(arrow);
      await grow();
      expect(moved.y).toBe(600 - 163);
    });

    it('leaves the map alone when something else has moved it since the pan', async () => {
      const moved = movingMap();
      await mount({ location: LOW });
      moved.y += 40;
      await grow();
      expect(currentMap.pans).toHaveLength(1);
    });

    it('waits for the pan under way to land', async () => {
      const moved = movingMap();
      await mount({ location: LOW });
      moved.y -= 100;
      await grow();
      moved.y += 100;
      await act(async () => { currentMap.fire('moveend'); });
      expect(moved.y).toBe(600 - 209);
    });
  });

  it('pans again when a fit moves the camera under the selection', async () => {
    await mount({ location: LOW });
    await act(async () => { currentMap.fire(CAMERA_FIT_EVENT); });
    await settle();
    expect(currentMap.pans).toHaveLength(2);
  });

  it('waits for a door\'s fly to finish', async () => {
    const flyInFlightRef = { current: true };
    await mount({ location: LOW, flyInFlightRef });
    expect(currentMap.pans).toHaveLength(0);
    flyInFlightRef.current = false;
    await act(async () => { currentMap.fire('moveend'); });
    await settle();
    expect(currentMap.pans).toHaveLength(1);
  });

  it('waits for a hidden pane to show: no pan at zero width', async () => {
    let width = 0;
    Object.defineProperty(currentMap.container, 'offsetWidth', { get: () => width, configurable: true });
    await mount({ location: LOW });
    expect(currentMap.pans).toHaveLength(0);
    width = SIZE.x;
    await act(async () => { currentMap.fire('resize'); });
    await settle();
    expect(currentMap.pans).toHaveLength(1);
  });

  it('does not pan back to a place the reader has panned off to the side, however the sheet grows', async () => {
    let x = 130;
    currentMap.latLngToContainerPoint = () => ({ x, y: 250 });
    await mount();
    x = -40;
    sheetHeight = 385;
    await act(async () => { resizeCallbacks.forEach((c) => c.run()); });
    expect(currentMap.pans).toHaveLength(0);
  });

  it('does not pan to a place Ask\'s camera has taken the view from', async () => {
    const viewTakenRef = { current: 'Seaham' };
    await mount({ location: LOW, viewTakenRef });
    expect(currentMap.pans).toHaveLength(0);
    expect(viewTakenRef.current).toBeNull();
  });

  it('looks again only when its own growth covers a place that was clear', async () => {
    // y = 250 is clear of 74 + 300 (limit 300) and covered by 74 + 385.
    currentMap.latLngToContainerPoint = () => ({ x: 130, y: 250 });
    const onSheetHeight = vi.fn();
    await mount({ onSheetHeight });
    expect(currentMap.pans).toHaveLength(0);
    sheetHeight = 250;
    await act(async () => { resizeCallbacks.forEach((c) => c.run()); });
    expect(currentMap.pans).toHaveLength(0);
    sheetHeight = 385;
    await act(async () => { resizeCallbacks.forEach((c) => c.run()); });
    expect(currentMap.pans).toHaveLength(1);
    expect(onSheetHeight).toHaveBeenLastCalledWith(385);
  });

  /** A map whose frame the test can shorten, with Leaflet's cached size and its refresh. */
  function shortenableMap(y) {
    const frame = { dom: SIZE.y, cached: SIZE.y, y };
    Object.defineProperty(currentMap.container, 'offsetHeight', { get: () => frame.dom, configurable: true });
    currentMap.getSize = () => ({ x: SIZE.x, y: frame.cached });
    currentMap.invalidateSize = vi.fn(() => { frame.cached = frame.dom; });
    currentMap.latLngToContainerPoint = () => ({ x: 130, y: frame.y });
    return frame;
  }
  const resized = () => act(async () => { resizeCallbacks.forEach((c) => c.run()); });

  it('pans when the map shortens and the sheet grows in one commit', async () => {
    // y = 290 is clear of 74 + 300 on a 700px frame (limit 300), and under 74 + 316 on a 665px one (249).
    const frame = shortenableMap(290);
    await mount();
    frame.dom = 665;
    sheetHeight = 316;
    await resized();
    expect(currentMap.invalidateSize).toHaveBeenCalledWith({ animate: false });
    expect(currentMap.pans).toHaveLength(1);
  });

  it('pans when only the map shortens over a place that was clear', async () => {
    const frame = shortenableMap(290);
    await mount();
    frame.dom = 620;
    await resized();
    expect(currentMap.pans).toHaveLength(1);
  });

  it.each([
    ['behind the sheet', 500],
    ['off the top of the frame and back under it', 650],
  ])('leaves alone a place the reader had panned %s', async (_, y) => {
    const frame = shortenableMap(200);
    await mount();
    frame.y = y;
    await act(async () => { currentMap.fire('moveend'); });
    frame.dom = 665;
    sheetHeight = 316;
    await resized();
    expect(currentMap.pans).toHaveLength(0);
  });

  it('pans for a place the reader moved into the clear and the sheet then covers', async () => {
    const frame = shortenableMap(600);
    await mount();
    expect(currentMap.pans).toHaveLength(1);
    frame.y = 290;
    await act(async () => { currentMap.fire('moveend'); });
    sheetHeight = 385;
    await resized();
    expect(currentMap.pans).toHaveLength(2);
  });

  it('ignores the full view\'s height, so the door fits keep the first view\'s', async () => {
    const onSheetHeight = vi.fn();
    await mount({ onSheetHeight });
    sheetHeight = 600;
    fireEvent.click(more());
    await act(async () => { resizeCallbacks.forEach((c) => c.run()); });
    expect(onSheetHeight.mock.calls.map((c) => c[0])).toEqual([300]);
  });

  it('reports 0 when the sheet goes', async () => {
    const onSheetHeight = vi.fn();
    const view = await mount({ onSheetHeight });
    view.unmount();
    expect(onSheetHeight).toHaveBeenLastCalledWith(0);
  });
});

describe('one tree in both views (getting-there-placement-plan.md §3)', () => {
  const scroller = () => screen.getByTestId('map-sheet-scroll');
  const action = () => screen.getByTestId('map-callout-go').parentElement;

  it('keeps the toggle and the action as the same nodes when it opens and closes, the action outside the scroller', async () => {
    await mount();
    const toggle = more();
    const row = action();
    const wrapper = scroller();
    for (const view of ['full', 'first']) {
      toggle.focus();
      fireEvent.click(toggle);
      expect(sheet()).toHaveAttribute('data-view', view);
      expect(more()).toBe(toggle);
      expect(action()).toBe(row);
      expect(scroller()).toBe(wrapper);
      expect(toggle).toHaveFocus();
      expect(scroller()).not.toContainElement(row);
      expect(scroller()).toContainElement(toggle);
    }
  });

  it('orders the full view: first view, toggle, rest, then the action', async () => {
    await mount();
    fireEvent.click(more());
    const order = [screen.getByTestId('map-callout-window-row'), more(), rest(), action()];
    order.slice(1).forEach((node, i) => {
      expect(order[i].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it('keeps the same order on a past window, the rating block above the toggle and "Zoom to it" last', async () => {
    await mount({ event: { ...EVENT, past: true } });
    fireEvent.click(more());
    const zoom = screen.getByTestId('map-callout-zoom');
    expect(scroller()).not.toContainElement(zoom);
    expect(rest().compareDocumentPosition(zoom) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('opens at the top: an old offset on the scroller or the body is dropped', async () => {
    await mount();
    scroller().scrollTop = 40;
    screen.getByTestId('map-sheet-body').scrollTop = 40;
    fireEvent.click(more());
    expect(scroller().scrollTop).toBe(0);
    expect(screen.getByTestId('map-sheet-body').scrollTop).toBe(0);
    scroller().scrollTop = 40;
    fireEvent.click(more());
    fireEvent.click(more());
    expect(scroller().scrollTop).toBe(0);
  });
});

describe('the scroll a sheet remembers for the card that replaces it', () => {
  it('is the body’s own, never that of a box inside it that scrolls sideways', async () => {
    const memory = createCardMemory();
    const write = vi.spyOn(memory, 'write');
    await act(async () => { render(<CardMemoryContext.Provider value={memory}>{element()}</CardMemoryContext.Provider>); });
    write.mockClear();
    fireEvent.scroll(screen.getByTestId('map-sheet-scroll'), { target: { scrollTop: 40 } });
    expect(write).toHaveBeenLastCalledWith(expect.anything(), { scroll: 40 });
    write.mockClear();
    fireEvent.scroll(screen.getByTestId('map-sheet-scroll').querySelector('[data-testid="map-callout-window"]').parentElement);
    expect(write).not.toHaveBeenCalled();
  });
});
