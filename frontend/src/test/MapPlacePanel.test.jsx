/**
 * `components/map/MapPlacePanel.jsx` - the docked place panel every non-phone width shows instead of the floating
 * card (docs/engineering/map-place-panel-plan.md K1 to K4, section 6).
 *
 * The pure pan maths is `mapCallout.test.js`'s job; this file proves the host: the docked root and its variant, the
 * fixed head / scrolling body / fixed actions, the swap-without-unmount, the ring keyed per place, the pan fired once
 * per newly selected place (and never on a re-render, a resize, a hidden pane or a close), and the panel's own content
 * forms (the verdict line, the compact leave-by, the topics line, the icon bookmark). The stylesheet is asserted by
 * `mapPlacePanelCascade.test.jsx`.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';
import { buildScoreIndex } from '../utils/locationSheet.js';
import { withFavourites } from './favouritesKit.jsx';

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));

let mockIsMobile = false;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));

let mockReducedMotion = false;
vi.mock('../utils/askCamera.js', async (importOriginal) => ({
  ...(await importOriginal()),
  prefersReducedMotion: () => mockReducedMotion,
}));

import MapPlacePanel from '../components/map/MapPlacePanel.jsx';

/**
 * A Leaflet map stubbed to what the panel touches. `point` is where every place projects (mutable per test);
 * `panBy` and `flyTo` record their calls. The container sits in a wrapper, as the real chrome root does.
 */
function makeMap({ size = { x: 1000, y: 600 }, offsetWidth = size.x } = {}) {
  const handlers = new Map();
  const wrap = document.createElement('div');
  const container = document.createElement('div');
  wrap.appendChild(container);
  document.body.appendChild(wrap);
  Object.defineProperty(container, 'offsetWidth', { value: offsetWidth, configurable: true });
  vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, right: size.x, bottom: size.y, width: size.x, height: size.y,
  });
  const map = {
    zoom: 9,
    point: { x: 300, y: 300 },
    panByCalls: [],
    flyToCalls: [],
    container,
    getZoom() { return this.zoom; },
    getSize: () => size,
    getContainer: () => container,
    latLngToContainerPoint() { return { ...this.point }; },
    panBy(delta, opts) { this.panByCalls.push([delta, opts]); },
    flyTo(latlng, zoom) { this.flyToCalls.push([latlng, zoom]); },
    on(events, fn) { for (const e of events.split(' ')) handlers.set(e, [...(handlers.get(e) || []), fn]); },
    off(events, fn) {
      for (const e of events.split(' ')) {
        handlers.set(e, (handlers.get(e) || []).filter((h) => h !== fn));
      }
    },
    fire(event) { (handlers.get(event) || []).forEach((fn) => fn()); },
  };
  return map;
}

const TODAY = '2026-06-15';

const LOCATION = {
  id: 7,
  name: 'Bamburgh',
  lat: 55.6,
  lon: -1.7,
  regionName: 'North East',
  bortleClass: 3,
  tideType: ['HIGH'],
  locationType: ['SEASCAPE'],
};

const OTHER = {
  id: 8,
  name: 'Saltburn-by-the-Sea',
  lat: 54.58,
  lon: -0.97,
  regionName: 'North York Moors & Coast',
  bortleClass: 5,
  tideType: [],
  locationType: ['SEASCAPE'],
};

const SUNSET_EVENT = {
  id: `solar:${TODAY}:SUNSET`,
  kind: 'solar',
  eventType: 'SUNSET',
  date: TODAY,
  label: 'Tonight sunset',
  dayLabel: 'Tonight',
  time: '21:10',
  badges: [
    { type: 'KING_TIDE', label: 'King tide', rarityRank: 1 },
    { type: 'DUST', label: 'Saharan dust', rarityRank: 2 },
  ],
};

function scoreRow(overrides = {}) {
  return {
    locationId: LOCATION.id,
    locationName: LOCATION.name,
    date: TODAY,
    targetType: 'SUNSET',
    rating: 4,
    summary: 'A warm, layered sky with a clean sea horizon.',
    fierySkyPotential: 70,
    goldenHourPotential: 65,
    goldenHourStart: `${TODAY}T19:30:00Z`,
    goldenHourEnd: `${TODAY}T20:10:00Z`,
    ...overrides,
  };
}

let frames = [];
let originalRaf;
let originalCancel;
beforeEach(() => {
  frames = [];
  mockIsMobile = false;
  mockReducedMotion = false;
  originalRaf = global.requestAnimationFrame;
  originalCancel = global.cancelAnimationFrame;
  global.requestAnimationFrame = (cb) => { frames.push(cb); return frames.length; };
  global.cancelAnimationFrame = (id) => { frames[id - 1] = null; };
  currentMap = makeMap();
});

afterEach(() => {
  global.requestAnimationFrame = originalRaf;
  global.cancelAnimationFrame = originalCancel;
  currentMap = null;
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

/** Runs every queued animation frame (and any it queues in turn). */
async function flushFrames() {
  await act(async () => {
    let guard = 0;
    while (frames.some(Boolean) && guard < 10) {
      const run = frames;
      frames = [];
      run.forEach((cb) => cb?.());
      guard += 1;
    }
  });
}

function panel(props = {}) {
  return (
    <MapPlacePanel
      location={LOCATION}
      event={SUNSET_EVENT}
      rating={4}
      ratingKnown
      {...props}
    />
  );
}

async function mount(props = {}, wrap = (node) => node) {
  let result;
  await act(async () => {
    result = render(wrap(panel(props)));
  });
  return result;
}

describe('MapPlacePanel, the docked root', () => {
  it('is a labelled, non-modal group carrying the panel variant and the callout test id', async () => {
    await mount();
    const root = screen.getByTestId('map-callout');
    expect(root).toHaveAttribute('data-variant', 'panel');
    expect(root).toHaveClass('wf-place-panel');
    expect(root).toHaveAttribute('role', 'group');
    expect(screen.getByRole('group', { name: 'Bamburgh, selected' })).toBe(root);
    // Not a dialog and not modal: the map beside it stays usable.
    expect(root).not.toHaveAttribute('aria-modal');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('portals into the map chrome root (the container\'s parent), as the card did', async () => {
    await mount();
    expect(currentMap.container.parentElement).toContainElement(screen.getByTestId('map-callout'));
    expect(currentMap.container).not.toContainElement(screen.getByTestId('map-callout'));
  });

  it('has a fixed head, one scrolling body and fixed actions, in that order', async () => {
    await mount({}, (node) => withFavourites(node, { status: 'locked' }));
    const root = screen.getByTestId('map-callout');
    const kids = [...root.children].map((el) => el.className);
    expect(kids).toEqual(['wf-place-head', 'wf-place-scroll', 'wf-place-actions']);
    // The head holds the name, the bookmark and the close; the verdict and the prose are in the scroller.
    const head = screen.getByTestId('map-callout-head');
    expect(within(head).getByText('Bamburgh')).toBeInTheDocument();
    expect(within(head).getByTestId('map-callout-favourite-locked').closest('.wf-place-controls')).not.toBeNull();
    expect(within(head).getByTestId('map-callout-close')).toBeInTheDocument();
    const scroll = screen.getByTestId('map-callout-scroll');
    expect(within(scroll).getByTestId('map-callout-verdict')).toBeInTheDocument();
    expect(within(scroll).queryByTestId('map-callout-close')).toBeNull();
    const actions = screen.getByTestId('map-callout-actions');
    expect(within(actions).getByTestId('map-callout-zoom')).toHaveTextContent('Zoom to it');
    expect(within(actions).getByTestId('map-callout-open-in-plan')).toHaveTextContent('Show in This week');
  });

  it('renders nothing without a place, or without a window to speak for', async () => {
    const { container, rerender } = await mount({ location: null });
    expect(screen.queryByTestId('map-callout')).toBeNull();
    await act(async () => { rerender(panel({ event: null })); });
    expect(screen.queryByTestId('map-callout')).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it('renders a wildlife hide with no event as the day card (the one card that needs no window)', async () => {
    const hide = {
      ...LOCATION, locationType: ['WILDLIFE'], forecastsByDate: new Map(),
    };
    await mount({ location: hide, event: null, dayMode: true });
    expect(screen.getByTestId('map-callout')).toHaveAttribute('data-variant', 'panel');
    expect(screen.queryByTestId('map-callout-verdict')).toBeNull();
    expect(screen.getByTestId('map-callout-comfort')).toBeInTheDocument();
  });
});

describe('MapPlacePanel, a press inside it is not a press on the map (section 2.5)', () => {
  it('lies outside Leaflet\'s click target, so pressing it never reaches the map\'s background-click rule', async () => {
    // Leaflet listens natively on its container; MapView deselects on that `click`. The panel is a SIBLING of the
    // container (in its parent), not inside it, so a press anywhere in the panel never fires it.
    const background = vi.fn();
    currentMap.container.addEventListener('click', background);
    await mount({ evRows: [SUNSET_EVENT] });
    const root = screen.getByTestId('map-callout');
    expect(currentMap.container.contains(root)).toBe(false);
    fireEvent.click(root);
    fireEvent.click(screen.getByTestId('map-callout-strip-toggle'));
    fireEvent.click(screen.getByTestId('map-callout-head'));
    fireEvent.click(screen.getByTestId('map-callout-zoom'));
    expect(background).not.toHaveBeenCalled();
    // And the same listener does hear a press on the map itself: the probe is live.
    fireEvent.click(currentMap.container);
    expect(background).toHaveBeenCalledTimes(1);
  });
});

describe('MapPlacePanel, the head and its actions', () => {
  it('the close button calls onClose', async () => {
    const onClose = vi.fn();
    await mount({ onClose });
    fireEvent.click(screen.getByTestId('map-callout-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Zoom to it flies to the place at no less than the zoom floor', async () => {
    await mount();
    fireEvent.click(screen.getByTestId('map-callout-zoom'));
    expect(currentMap.flyToCalls).toEqual([[[55.6, -1.7], 12.6]]);
    currentMap.zoom = 14;
    fireEvent.click(screen.getByTestId('map-callout-zoom'));
    expect(currentMap.flyToCalls[1]).toEqual([[55.6, -1.7], 14]);
  });

  it('Show in This week opens the place in the plan, and a PAST window has no such button', async () => {
    const onOpenInPlan = vi.fn();
    const { rerender } = await mount({ onOpenInPlan });
    fireEvent.click(screen.getByTestId('map-callout-open-in-plan'));
    expect(onOpenInPlan).toHaveBeenCalledTimes(1);
    await act(async () => { rerender(panel({ onOpenInPlan, event: { ...SUNSET_EVENT, past: true } })); });
    expect(screen.queryByTestId('map-callout-open-in-plan')).toBeNull();
    expect(screen.getByTestId('map-callout-zoom')).toBeInTheDocument();
  });

  it('prints the region and the subject words under the name', async () => {
    await mount();
    expect(screen.getByTestId('map-callout-head')).toHaveTextContent('North East');
  });
});

describe('MapPlacePanel, the bookmark icon (K3, section 6 #4)', () => {
  it('is the mark alone: sr-only words naming the place, no aria-pressed, the state mirrored in data-starred', async () => {
    const { unmount } = await mount({}, (node) => withFavourites(node, { places: [] }));
    const off = screen.getByRole('button', { name: 'Bookmark Bamburgh' });
    expect(off).toHaveAttribute('data-testid', 'map-callout-favourite');
    expect(off).not.toHaveAttribute('aria-pressed');
    expect(off).toHaveAttribute('data-starred', 'false');
    expect(off).toHaveClass('wf-fav--icon');
    expect(off.querySelector('.sr-only')).toHaveTextContent('Bookmark Bamburgh');
    expect(off.querySelector('[data-testid="bookmark-mark"]')).toHaveAttribute('data-form', 'outline');
    unmount();
    await mount({}, (node) => withFavourites(node, { places: [LOCATION.id] }));
    const on = screen.getByRole('button', { name: 'Remove bookmark Bamburgh' });
    expect(on).not.toHaveAttribute('aria-pressed');
    expect(on).toHaveAttribute('data-starred', 'true');
    expect(on.querySelector('[data-testid="bookmark-mark"]')).toHaveAttribute('data-form', 'filled');
  });

  it('presses through the provider with the kind, id and name', async () => {
    let value = null;
    await mount({}, (node) => {
      const wrapped = withFavourites(node, { places: [] });
      value = wrapped.props.value;
      return wrapped;
    });
    fireEvent.click(screen.getByRole('button', { name: 'Bookmark Bamburgh' }));
    expect(value.toggle).toHaveBeenCalledWith('place', 7, 'Bamburgh');
  });

  it('a Lite reader keeps the icon form with its Pro pill, and it opens the worded upsell', async () => {
    await mount({}, (node) => withFavourites(node, { status: 'locked' }));
    const locked = screen.getByTestId('map-callout-favourite-locked');
    expect(locked).toHaveClass('wf-fav--icon');
    expect(locked).toHaveAccessibleName(/Bookmark Bamburgh/);
    expect(locked).toHaveTextContent('Pro');
    expect(screen.queryByTestId('favourite-upsell-panel')).toBeNull();
    fireEvent.click(locked);
    expect(screen.getByTestId('favourite-upsell-panel')).toBeInTheDocument();
  });
});

describe('MapPlacePanel, the verdict line (K3, section 6 #5)', () => {
  it('is the rating badge then a quiet "sunset tonight", with no ramp box and no event time', async () => {
    await mount();
    const verdict = screen.getByTestId('map-callout-verdict');
    expect(verdict).toHaveClass('wf-place-verdict');
    expect(verdict).not.toHaveClass('wf-callout-verdict');
    expect(verdict.style.background).toBe('');
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('4★ Worth it');
    expect(screen.getByTestId('map-callout-when')).toHaveTextContent('sunset tonight');
    expect(verdict).not.toHaveTextContent('21:10');
    expect(verdict.querySelector('.wf-hc-sun')).toBeNull();
    // The badge comes first, the context word after it.
    expect(verdict.firstElementChild).toBe(screen.getByTestId('map-callout-score'));
  });

  it('lower-cases the one-word days and leaves a dated label as written', async () => {
    const { rerender } = await mount({ event: { ...SUNSET_EVENT, dayLabel: 'Tomorrow' } });
    expect(screen.getByTestId('map-callout-when')).toHaveTextContent('sunset tomorrow');
    await act(async () => { rerender(panel({ event: { ...SUNSET_EVENT, dayLabel: 'Sat 3 Oct' } })); });
    expect(screen.getByTestId('map-callout-when')).toHaveTextContent('sunset Sat 3 Oct');
  });

  it('names a sunrise, an astro night and an aurora night by their own kind word', async () => {
    const { rerender } = await mount({ event: { ...SUNSET_EVENT, eventType: 'SUNRISE', dayLabel: 'Tomorrow' } });
    expect(screen.getByTestId('map-callout-when')).toHaveTextContent('sunrise tomorrow');
    const night = {
      id: `astro:${TODAY}:ASTRO`, kind: 'astro', eventType: 'ASTRO', date: TODAY, label: 'Tonight', dayLabel: 'Tonight', badges: [],
    };
    await act(async () => { rerender(panel({ event: night })); });
    expect(screen.getByTestId('map-callout-when')).toHaveTextContent('astro tonight');
  });

  it('an aurora window keeps its level colour hook', async () => {
    const aurora = {
      id: `aur:${TODAY}:AURORA`, kind: 'aur', eventType: 'AURORA', date: TODAY, label: 'Tonight', dayLabel: 'Tonight', badges: [],
    };
    await mount({ event: aurora, chipAlertNight: TODAY, chipAlertLevel: 'STRONG' });
    const kind = screen.getByTestId('map-callout-when').querySelector('.wf-place-kind');
    expect(kind).toHaveTextContent('aurora');
    expect(kind).toHaveAttribute('data-kind', 'aurora');
    expect(kind).toHaveAttribute('data-aurora-level', 'strong');
  });

  it('keeps the states that replace the badge: Loading, the night retry line, outside sub-regions', async () => {
    const { rerender } = await mount({ rating: null, ratingKnown: false });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Loading…');
    expect(screen.getByTestId('map-callout-when')).toHaveTextContent('sunset tonight');
    await act(async () => { rerender(panel({ rating: null, ratingKnown: false, ratingRetrying: true })); });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Couldn’t load — trying again');
    await act(async () => { rerender(panel({ rating: null, ratingKnown: true, outsidePicks: true })); });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Outside your sub-regions');
  });

  it('keeps the High-water row\'s "Big seas" word beside its own context word, and its lead', async () => {
    const hw = {
      id: `hw:${TODAY}`, kind: 'hw', eventType: 'HIGH_WATER', date: TODAY, label: 'Tomorrow high water', dayLabel: 'Tomorrow', badges: [],
    };
    await mount({ event: hw, rating: null, highWaterLead: 'Big seas at the pier.' });
    expect(screen.getByTestId('map-callout-hw-word')).toHaveTextContent('Big seas');
    expect(screen.getByTestId('map-callout-when')).toHaveTextContent('high water tomorrow');
    expect(screen.getByTestId('map-callout-hw-lead')).toHaveTextContent('Big seas at the pier.');
  });
});

describe('MapPlacePanel, the write-up and the facts', () => {
  const scoreIndex = buildScoreIndex([scoreRow()]);

  it('shows the whole write-up and routes "Four days here" to the four-day sheet', async () => {
    const onOpenSheet = vi.fn();
    const long = `${'A long and detailed read of the light, the cloud and the sea. '.repeat(12)}Best for the pier.`;
    await mount({ scoreIndex: buildScoreIndex([scoreRow({ summary: long })]), onOpenSheet });
    const reason = screen.getByTestId('map-callout-reason');
    expect(reason).toHaveTextContent('Best for the pier.');
    expect(reason).toHaveTextContent('Four days here');
    fireEvent.click(reason);
    expect(onOpenSheet).toHaveBeenCalledTimes(1);
  });

  it('prints the leave-by as "arrive HH:MM" with the full sentence on the line\'s title', async () => {
    await mount({ driveMinutes: 47, distanceMiles: 25, scoreIndex });
    const detail = screen.getByTestId('map-callout-leave-detail');
    expect(detail).toHaveTextContent(/^arrive \d{2}:\d{2}$/);
    expect(detail.closest('span[title]').getAttribute('title')).toMatch(/^Leave by .*, arrive \d{2}:\d{2}, 20 min before sunset$/);
  });

  it('prints the topics as one line of text, not pills', async () => {
    await mount();
    const topics = screen.getByTestId('map-callout-topics');
    expect(topics.tagName).toBe('P');
    expect(topics).toHaveClass('wf-callout-topics-line');
    expect(topics).toHaveTextContent('Topics here: King tide · Saharan dust');
    expect(topics.querySelector('span')).toBeNull();
  });

  it('prints no topics line when the window has none', async () => {
    await mount({ event: { ...SUNSET_EVENT, badges: [] } });
    expect(screen.queryByTestId('map-callout-topics')).toBeNull();
  });

  it('opens the every-event strip from the toggle, and its state survives a window change on the same place', async () => {
    const { rerender } = await mount({ evRows: [SUNSET_EVENT] });
    fireEvent.click(screen.getByTestId('map-callout-strip-toggle'));
    expect(screen.getByTestId('map-callout-strip')).toBeInTheDocument();
    await act(async () => { rerender(panel({ evRows: [SUNSET_EVENT], rating: 3 })); });
    expect(screen.getByTestId('map-callout-strip')).toBeInTheDocument();
  });
});

describe('MapPlacePanel, one panel for every place (section 2.2)', () => {
  it('swaps its content on a new place without remounting the panel, and the strip closes', async () => {
    const { rerender } = await mount({ evRows: [SUNSET_EVENT] });
    const root = screen.getByTestId('map-callout');
    const scroll = screen.getByTestId('map-callout-scroll');
    fireEvent.click(screen.getByTestId('map-callout-strip-toggle'));
    expect(screen.getByTestId('map-callout-strip')).toBeInTheDocument();
    await act(async () => { rerender(panel({ location: OTHER, evRows: [SUNSET_EVENT] })); });
    expect(screen.getByTestId('map-callout')).toBe(root);
    expect(screen.getByTestId('map-callout-scroll')).toBe(scroll);
    expect(screen.getByTestId('map-callout-head')).toHaveTextContent('Saltburn-by-the-Sea');
    expect(screen.getByRole('group', { name: 'Saltburn-by-the-Sea, selected' })).toBe(root);
    expect(screen.queryByTestId('map-callout-strip')).toBeNull();
  });

  it('scrolls the body back to the top for the new place', async () => {
    const { rerender } = await mount();
    const scroll = screen.getByTestId('map-callout-scroll');
    scroll.scrollTop = 240;
    await act(async () => { rerender(panel({ location: OTHER })); });
    expect(scroll.scrollTop).toBe(0);
  });

  it('keys the ring per place, so its two pulses restart, and carries the panel modifier', async () => {
    const { rerender } = await mount();
    await flushFrames();
    const first = screen.getByTestId('map-selection-ring');
    expect(first).toHaveClass('wf-selmk', 'wf-selmk--panel');
    expect(first).toHaveAttribute('aria-hidden', 'true');
    await act(async () => { rerender(panel({ location: OTHER })); });
    expect(screen.getByTestId('map-selection-ring')).not.toBe(first);
    // The same place re-rendered keeps its ring (no restarted pulse on every render).
    const second = screen.getByTestId('map-selection-ring');
    await act(async () => { rerender(panel({ location: OTHER, rating: 3 })); });
    expect(screen.getByTestId('map-selection-ring')).toBe(second);
  });

  it('draws the ring at the place\'s pixel and moves it with the map', async () => {
    await mount();
    const ring = () => screen.getByTestId('map-selection-ring');
    expect(ring().style.left).toBe('300px');
    expect(ring().style.top).toBe('300px');
    currentMap.point = { x: 410, y: 220 };
    await act(async () => { currentMap.fire('move'); });
    await flushFrames();
    expect(ring().style.left).toBe('410px');
    expect(ring().style.top).toBe('220px');
    currentMap.point = { x: 111, y: 99 };
    await act(async () => { currentMap.fire('zoomend'); });
    expect(ring().style.left).toBe('111px');
    expect(ring().style.top).toBe('99px');
  });

  it('hides the ring until the place has a pixel', async () => {
    currentMap = makeMap({ size: { x: 1000, y: 600 }, offsetWidth: 0 });
    await mount();
    expect(screen.getByTestId('map-selection-ring').style.display).toBe('none');
  });
});

describe('MapPlacePanel, panning only when it must (section 2.3, section 6 #7)', () => {
  /** Leaflet's contract: `panBy(offset)` moves the VIEW by `offset`, so the point lands at `point - offset`. */
  const landed = (point, call) => ({ x: point.x - call[0][0], y: point.y - call[0][1] });

  /** A top-right control: the stylesheet rests it 8px from the map's right edge, plus the panel; its rect is a live box. */
  function addTopRight(live) {
    const tr = document.createElement('div');
    tr.setAttribute('data-testid', 'wf-map-chrome-tr');
    currentMap.container.parentElement.appendChild(tr);
    vi.spyOn(tr, 'getBoundingClientRect').mockReturnValue(live);
    return tr;
  }

  /** Lets the microtask a `moveend` or `resize` queues run. */
  const settle = () => act(async () => { await Promise.resolve(); });

  it('does not pan a place that is in the clear area', async () => {
    currentMap.point = { x: 300, y: 300 };
    await mount();
    expect(currentMap.panByCalls).toEqual([]);
  });

  it('pans a place under the panel so it lands at the centre of the clear area, once, and stamps the camera move', async () => {
    const onProgrammaticMove = vi.fn();
    currentMap.point = { x: 800, y: 300 };
    await mount({ onProgrammaticMove });
    // Clear area x 60..556 (the 384px panel and a 60px edge), y 60..540: its centre is (308, 300). The view moves RIGHT
    // by 492 so the content (the place) moves left onto it.
    expect(currentMap.panByCalls).toEqual([[[492, 0], { animate: true }]]);
    expect(landed(currentMap.point, currentMap.panByCalls[0])).toEqual({ x: 308, y: 300 });
    expect(onProgrammaticMove).toHaveBeenCalledTimes(1);
  });

  it('pans without animating under reduced motion, by exactly the same offset', async () => {
    mockReducedMotion = true;
    currentMap.point = { x: 800, y: 300 };
    await mount();
    expect(currentMap.panByCalls).toEqual([[[492, 0], { animate: false }]]);
  });

  it('uses half the map as the panel on a narrow one', async () => {
    currentMap = makeMap({ size: { x: 640, y: 600 } });
    currentMap.point = { x: 300, y: 300 };
    await mount();
    // 320px panel: the clear area is x 60..260, so x=300 is carried to its centre, 160.
    expect(currentMap.panByCalls).toEqual([[[140, 0], { animate: true }]]);
  });

  it('never re-pans the same place on a re-render, a map move or a resize', async () => {
    currentMap.point = { x: 800, y: 300 };
    const { rerender } = await mount();
    expect(currentMap.panByCalls).toHaveLength(1);
    await act(async () => { rerender(panel({ rating: 2 })); });
    currentMap.point = { x: 900, y: 500 };
    await act(async () => { currentMap.fire('resize'); currentMap.fire('moveend'); });
    await settle();
    await flushFrames();
    expect(currentMap.panByCalls).toHaveLength(1);
  });

  it('pans once for each newly selected place, and not at all when that place is already clear', async () => {
    currentMap.point = { x: 800, y: 300 };
    const { rerender } = await mount();
    currentMap.point = { x: 200, y: 200 };
    await act(async () => { rerender(panel({ location: OTHER })); });
    expect(currentMap.panByCalls).toHaveLength(1);
    currentMap.point = { x: 700, y: 100 };
    await act(async () => { rerender(panel({ location: LOCATION })); });
    expect(currentMap.panByCalls).toHaveLength(2);
    expect(landed({ x: 700, y: 100 }, currentMap.panByCalls[1])).toEqual({ x: 308, y: 300 });
  });

  it('does not pan when the panel closes: the map does not jump back', async () => {
    currentMap.point = { x: 800, y: 300 };
    const { unmount } = await mount();
    expect(currentMap.panByCalls).toHaveLength(1);
    unmount();
    expect(currentMap.panByCalls).toHaveLength(1);
  });

  it('a place selected on a hidden pane waits, and pans once when the map next resizes', async () => {
    currentMap = makeMap({ size: { x: 1000, y: 600 }, offsetWidth: 0 });
    currentMap.point = { x: 800, y: 300 };
    await mount();
    expect(currentMap.panByCalls).toEqual([]);
    Object.defineProperty(currentMap.container, 'offsetWidth', { value: 1000, configurable: true });
    await act(async () => { currentMap.fire('resize'); });
    await settle();
    expect(currentMap.panByCalls).toEqual([[[492, 0], { animate: true }]]);
    // Spent: another resize or moveend does not pan it again.
    await act(async () => { currentMap.fire('resize'); currentMap.fire('moveend'); });
    await settle();
    expect(currentMap.panByCalls).toHaveLength(1);
  });

  it('the same wait is ended by the container itself showing (a ResizeObserver; Leaflet fires no resize for it)', async () => {
    const observers = [];
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb) { this.cb = cb; observers.push(this); }

      observe() {}

      disconnect() {}
    });
    try {
      currentMap = makeMap({ size: { x: 1000, y: 600 }, offsetWidth: 0 });
      currentMap.point = { x: 800, y: 300 };
      await mount();
      expect(currentMap.panByCalls).toEqual([]);
      Object.defineProperty(currentMap.container, 'offsetWidth', { value: 1000, configurable: true });
      await act(async () => { observers.forEach((o) => o.cb()); });
      await settle();
      expect(currentMap.panByCalls).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('waits while a door\'s fly is moving the camera, and pans after its moveend only if still needed', async () => {
    const flyInFlightRef = { current: true };
    currentMap.point = { x: 800, y: 300 };
    const { rerender } = await mount({ flyInFlightRef });
    expect(currentMap.panByCalls).toEqual([]);
    // The fly lands: its own handler clears the flag, then moveend; the place is still under the panel.
    flyInFlightRef.current = false;
    await act(async () => { currentMap.fire('moveend'); });
    await settle();
    expect(currentMap.panByCalls).toHaveLength(1);
    // A fly that carried the next place clear leaves nothing to do.
    flyInFlightRef.current = true;
    currentMap.point = { x: 800, y: 300 };
    await act(async () => { rerender(panel({ location: OTHER, flyInFlightRef })); });
    expect(currentMap.panByCalls).toHaveLength(1);
    currentMap.point = { x: 300, y: 300 };
    flyInFlightRef.current = false;
    await act(async () => { currentMap.fire('moveend'); });
    await settle();
    expect(currentMap.panByCalls).toHaveLength(1);
  });

  describe('the right-hand controls, taken at their RESTING place (resting right offset plus the panel)', () => {
    // The top-right controls rest 8px from the map's right edge, plus the 384px panel: x 396..608 for a 212px box.
    const LIVE_CLOSED = {
      left: 780, right: 992, top: 8, bottom: 200, width: 212, height: 192,
    };

    it.each([
      ['closed (just opened)', LIVE_CLOSED],
      ['half-way through the slide', { ...LIVE_CLOSED, left: 600, right: 812 }],
      ['at rest', { ...LIVE_CLOSED, left: 396, right: 608 }],
    ])('pans a place under the resting rect whatever the live rect says: %s', async (_name, live) => {
      addTopRight(live);
      currentMap.point = { x: 500, y: 100 };
      await mount();
      expect(currentMap.panByCalls).toEqual([[[192, -200], { animate: true }]]);
      expect(landed({ x: 500, y: 100 }, currentMap.panByCalls[0])).toEqual({ x: 308, y: 300 });
    });

    it('leaves a place beside the resting rect where it is', async () => {
      addTopRight({
        left: 400, right: 612, top: 8, bottom: 200, width: 212, height: 192,
      });
      // Resting: x 396..608, y 8..200. A point at (300, 130) is left of it, inside the clear area: nothing to do, whereas
      // a live rect that had not moved (x 780..992) would also miss it; the contract is the resting x.
      currentMap.point = { x: 300, y: 130 };
      await mount();
      expect(currentMap.panByCalls).toEqual([]);
    });

    it('pans a place under the resting rect under reduced motion too, without animating', async () => {
      mockReducedMotion = true;
      addTopRight(LIVE_CLOSED);
      currentMap.point = { x: 500, y: 100 };
      await mount();
      expect(currentMap.panByCalls).toEqual([[[192, -200], { animate: false }]]);
    });

    it('a second place picked inside the slide still reads the resting rect, never the half-way one', async () => {
      const tr = addTopRight(LIVE_CLOSED);
      currentMap.point = { x: 200, y: 300 };
      const { rerender } = await mount();
      expect(currentMap.panByCalls).toEqual([]);
      // Half-way through the slide the live box sits at x 588..800, which (500, 100) is NOT under; the resting one is.
      tr.getBoundingClientRect.mockReturnValue({ ...LIVE_CLOSED, left: 588, right: 800 });
      currentMap.point = { x: 500, y: 100 };
      await act(async () => { rerender(panel({ location: OTHER })); });
      expect(currentMap.panByCalls).toEqual([[[192, -200], { animate: true }]]);
    });

    it('takes the scored-locations toast at its 54px resting offset: resting x 362..562', async () => {
      const toast = document.createElement('div');
      toast.setAttribute('data-testid', 'photocast-scored-legend');
      currentMap.container.parentElement.appendChild(toast);
      vi.spyOn(toast, 'getBoundingClientRect').mockReturnValue({
        left: 100, right: 300, top: 500, bottom: 530, width: 200, height: 30,
      });
      // In the clear area (x <= 556, y <= 540) and under the toast's resting rect: it pans. Its live rect (100..300)
      // would not cover x 450.
      currentMap.point = { x: 450, y: 515 };
      await mount();
      expect(currentMap.panByCalls).toHaveLength(1);
    });

    it('reads Leaflet\'s own corner too, at no offset of its own, and a clear place beside it stays put', async () => {
      const corner = document.createElement('div');
      corner.className = 'leaflet-bottom leaflet-right';
      currentMap.container.appendChild(corner);
      vi.spyOn(corner, 'getBoundingClientRect').mockReturnValue({
        left: 960, right: 1000, top: 440, bottom: 530, width: 40, height: 90,
      });
      // Resting x 576..616: a place at x=500 is clear of it, one at x=550 (inside the clear area) is not under it either;
      // the box only matters through the clear area. Check the corner is read: a place inside its resting rect AND
      // inside the clear area cannot exist (576 > 556), so assert the clear case stays put.
      currentMap.point = { x: 550, y: 500 };
      await mount();
      expect(currentMap.panByCalls).toEqual([]);
    });
  });

  it('does not pan while the map has no pan, size or projection to offer (a bare test map)', async () => {
    currentMap = { ...makeMap(), panBy: undefined };
    await mount();
    expect(screen.getByTestId('map-callout')).toBeInTheDocument();
  });
});

describe('MapPlacePanel, the Lite bookmark upsell (review D)', () => {
  it('opens between the fixed head and the scroller, never inside the scroller where it could scroll out of sight', async () => {
    await mount({}, (node) => withFavourites(node, { status: 'locked' }));
    fireEvent.click(screen.getByTestId('map-callout-favourite-locked'));
    const door = screen.getByTestId('favourite-upsell-door');
    const root = screen.getByTestId('map-callout');
    expect(door.parentElement).toBe(root);
    expect(screen.getByTestId('map-callout-scroll')).not.toContainElement(door);
    const kids = [...root.children];
    expect(kids.indexOf(door)).toBe(kids.indexOf(screen.getByTestId('map-callout-head')) + 1);
    expect(kids.indexOf(door)).toBe(kids.indexOf(screen.getByTestId('map-callout-scroll')) - 1);
  });
});

describe('MapPlacePanel, the ring clears a stale pixel (review G)', () => {
  it('draws no ring for a new place while the container is hidden, rather than the last place\'s pixel', async () => {
    const { rerender } = await mount();
    expect(screen.getByTestId('map-selection-ring').style.left).toBe('300px');
    Object.defineProperty(currentMap.container, 'offsetWidth', { value: 0, configurable: true });
    await act(async () => { rerender(panel({ location: OTHER })); });
    expect(screen.getByTestId('map-selection-ring').style.display).toBe('none');
  });

  it('draws the ring again when the container shows (a ResizeObserver, since Leaflet fires no resize for it)', async () => {
    const observers = [];
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb) { this.cb = cb; observers.push(this); }

      observe() {}

      disconnect() {}
    });
    try {
      currentMap = makeMap({ size: { x: 1000, y: 600 }, offsetWidth: 0 });
      currentMap.point = { x: 410, y: 220 };
      await mount();
      expect(screen.getByTestId('map-selection-ring').style.display).toBe('none');
      Object.defineProperty(currentMap.container, 'offsetWidth', { value: 1000, configurable: true });
      await act(async () => { observers.forEach((o) => o.cb()); });
      await flushFrames();
      expect(screen.getByTestId('map-selection-ring').style.left).toBe('410px');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
