/**
 * `components/map/MapPlacePanel.jsx` sharing Ask's column (docs/engineering/map-place-panel-plan.md K5, section 3 and
 * section 6 #15 to #24): hosted in the dock's slot with "‹ Back to Ask" in place of the close button, Escape that does
 * the same, "Pick n of N" with its arrows, the host that MOVES between the map's edge and the slot instead of
 * remounting, the pan that has no panel to clear while stacked, and the cover that makes Ask's body inert.
 *
 * The map-side wiring (which mode, the pick door, Back's focus) is `MapViewAsk.test.jsx`'s; the dock's half is
 * `AskShellPlaceSlot.test.jsx`; the stylesheet is `mapPlacePanelCascade.test.jsx`.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';
import { AskPlaceSlotContext, createCoverStore } from '../context/AskPlaceSlotContext.jsx';
import { escapeAnswered } from '../utils/mapEscape.js';
import {
  LOCATION, OTHER, SUNSET_EVENT, makeMap,
} from './placePanelKit.jsx';

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../utils/askCamera.js', async (importOriginal) => ({
  ...(await importOriginal()),
  prefersReducedMotion: () => false,
}));

import MapPlacePanel from '../components/map/MapPlacePanel.jsx';

/** An Ask dock's stage: the body (with a field in it) and the slot the panel stacks in. */
function makeStage() {
  const stage = document.createElement('div');
  stage.className = 'wf-ask-dock-stage';
  const body = document.createElement('div');
  const field = document.createElement('input');
  body.appendChild(field);
  const slot = document.createElement('div');
  slot.setAttribute('data-place-slot', '');
  stage.append(body, slot);
  document.body.appendChild(stage);
  return { stage, body, field, slot };
}

const NAV = {
  n: 2, total: 3, canPrev: true, canNext: true, onStep: vi.fn(),
};

let cover;
let stageParts;

function panel(props = {}) {
  return (
    <AskPlaceSlotContext.Provider value={{ cover }}>
      <MapPlacePanel
        location={LOCATION}
        event={SUNSET_EVENT}
        rating={4}
        ratingKnown
        walkMinutes={null}
        {...props}
      />
    </AskPlaceSlotContext.Provider>
  );
}

async function mount(props = {}) {
  let result;
  await act(async () => { result = render(panel(props)); });
  return result;
}

beforeEach(() => {
  currentMap = makeMap();
  cover = createCoverStore();
  stageParts = makeStage();
  NAV.onStep.mockReset();
});

afterEach(() => {
  currentMap = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('hosted over Ask', () => {
  it('lives in the dock\'s slot, not the map\'s chrome root, with the ring left on the map', async () => {
    await mount({ stackNode: stageParts.slot });

    const root = screen.getByTestId('map-callout');
    expect(stageParts.slot).toContainElement(root);
    expect(root).toHaveAttribute('data-placement', 'stacked');
    expect(currentMap.container.parentElement).not.toContainElement(root);
    // The ring marks the place on the map whichever column the panel is in.
    expect(currentMap.container.parentElement).toContainElement(screen.getByTestId('map-selection-ring'));
    expect(stageParts.slot).not.toContainElement(screen.getByTestId('map-selection-ring'));
  });

  it('shows "Back to Ask" in the bar and no close button (the bookmark stays)', async () => {
    const onBackToAsk = vi.fn();
    const onClose = vi.fn();
    await mount({ stackNode: stageParts.slot, onBackToAsk, onClose });

    expect(within(screen.getByTestId('map-place-bar')).getByTestId('map-place-back')).toHaveTextContent('Back to Ask');
    expect(screen.queryByTestId('map-callout-close')).toBeNull();
    expect(within(screen.getByTestId('map-callout-head')).getByText('Bamburgh')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('map-place-back'));
    expect(onBackToAsk).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps the close button, and no Back, at the map\'s edge', async () => {
    await mount({});

    expect(screen.getByTestId('map-callout')).toHaveAttribute('data-placement', 'edge');
    expect(screen.getByTestId('map-callout-close')).toBeInTheDocument();
    expect(screen.queryByTestId('map-place-back')).toBeNull();
    expect(screen.queryByTestId('map-place-bar')).toBeNull();
  });

  it('Escape inside it is Back to Ask: the press is answered here and goes no further', async () => {
    const onBackToAsk = vi.fn();
    const above = vi.fn();
    await mount({ stackNode: stageParts.slot, onBackToAsk });
    // What would hear the same press further up: Ask's own listener on the dock, and the map view's on the document.
    stageParts.stage.addEventListener('keydown', above);
    document.addEventListener('keydown', above);

    const notPrevented = fireEvent.keyDown(screen.getByTestId('map-place-back'), { key: 'Escape' });

    expect(onBackToAsk).toHaveBeenCalledTimes(1);
    expect(notPrevented).toBe(false);
    expect(above).not.toHaveBeenCalled();
    document.removeEventListener('keydown', above);
  });

  it('an Escape another layer inside has already answered is not a second Back to Ask', async () => {
    const onBackToAsk = vi.fn();
    await mount({ stackNode: stageParts.slot, onBackToAsk });
    const back = screen.getByTestId('map-place-back');
    back.addEventListener('keydown', (e) => e.preventDefault());

    fireEvent.keyDown(back, { key: 'Escape' });

    expect(onBackToAsk).not.toHaveBeenCalled();
  });

  it('Escape at the map\'s edge is not the panel\'s: the map pane\'s own ladder answers it', async () => {
    const onBackToAsk = vi.fn();
    await mount({ onBackToAsk });

    fireEvent.keyDown(screen.getByTestId('map-callout-close'), { key: 'Escape' });

    expect(onBackToAsk).not.toHaveBeenCalled();
  });

  it('other keys are not Back to Ask', async () => {
    const onBackToAsk = vi.fn();
    await mount({ stackNode: stageParts.slot, onBackToAsk });

    fireEvent.keyDown(screen.getByTestId('map-place-back'), { key: 'Enter' });
    fireEvent.keyDown(screen.getByTestId('map-place-back'), { key: 'a' });

    expect(onBackToAsk).not.toHaveBeenCalled();
  });
});

describe('covering Ask', () => {
  it('covers Ask while stacked and uncovers it when the panel goes', async () => {
    const { unmount } = await mount({ stackNode: stageParts.slot });
    expect(cover.get()).toBe(true);

    unmount();
    expect(cover.get()).toBe(false);
  });

  it('does not cover Ask at the map\'s edge', async () => {
    await mount({});
    expect(cover.get()).toBe(false);
  });

  it('uncovers Ask when the panel moves back to the map\'s edge', async () => {
    const { rerender } = await mount({ stackNode: stageParts.slot });
    expect(cover.get()).toBe(true);

    await act(async () => { rerender(panel({})); });
    expect(cover.get()).toBe(false);
  });

  it('moves focus into the panel before Ask is covered when focus was in Ask\'s body', async () => {
    stageParts.field.focus();
    expect(document.activeElement).toBe(stageParts.field);
    const seenWhenCovered = [];
    cover.subscribe(() => seenWhenCovered.push(document.activeElement));

    await mount({ stackNode: stageParts.slot });

    expect(screen.getByTestId('map-place-back')).toHaveFocus();
    // The cover was set with focus already in the panel, never with it left on a field about to be inert.
    expect(seenWhenCovered).toEqual([screen.getByTestId('map-place-back')]);
  });

  it('leaves focus where it was when it was not in Ask (a click on a marker)', async () => {
    const marker = document.createElement('button');
    document.body.appendChild(marker);
    marker.focus();

    await mount({ stackNode: stageParts.slot });

    expect(marker).toHaveFocus();
  });
});

describe('one host, moved: Ask opening or closing under the panel does not remount it', () => {
  it('keeps the same DOM nodes, the scroll and the focus when it moves from the map\'s edge into Ask\'s slot', async () => {
    const { rerender } = await mount({});
    const root = screen.getByTestId('map-callout');
    const scroller = screen.getByTestId('map-callout-scroll');
    scroller.scrollTop = 120;
    screen.getByTestId('map-callout-go').focus();

    await act(async () => { rerender(panel({ stackNode: stageParts.slot })); });

    expect(screen.getByTestId('map-callout')).toBe(root);
    expect(stageParts.slot).toContainElement(root);
    expect(screen.getByTestId('map-callout-scroll').scrollTop).toBe(120);
    // The re-insert would have dropped focus; it is put back on the same control.
    expect(screen.getByTestId('map-callout-go')).toHaveFocus();
  });

  it('and back again when Ask closes', async () => {
    const { rerender } = await mount({ stackNode: stageParts.slot });
    const root = screen.getByTestId('map-callout');

    await act(async () => { rerender(panel({})); });

    expect(screen.getByTestId('map-callout')).toBe(root);
    expect(currentMap.container.parentElement).toContainElement(root);
    expect(root).toHaveAttribute('data-placement', 'edge');
  });

  it('takes its DOM with it when the place is deselected', async () => {
    const { rerender } = await mount({ stackNode: stageParts.slot });
    await act(async () => { rerender(panel({ stackNode: stageParts.slot, location: null })); });

    expect(screen.queryByTestId('map-callout')).toBeNull();
    expect(stageParts.slot.querySelector('.wf-place-host')?.childElementCount ?? 0).toBe(0);
  });

  it('swaps one place for another stacked, without leaving the slot or closing', async () => {
    const { rerender } = await mount({ stackNode: stageParts.slot });
    const root = screen.getByTestId('map-callout');

    await act(async () => { rerender(panel({ stackNode: stageParts.slot, location: OTHER })); });

    expect(screen.getByTestId('map-callout')).toBe(root);
    expect(within(screen.getByTestId('map-callout-head')).getByText('Saltburn-by-the-Sea')).toBeInTheDocument();
  });
});

describe('Pick n of N', () => {
  it('reads the pick and steps through the answer with the arrows', async () => {
    await mount({ stackNode: stageParts.slot, pickNav: NAV });

    expect(screen.getByTestId('map-place-pick-n')).toHaveTextContent('Pick 2 of 3');
    fireEvent.click(screen.getByTestId('map-place-pick-prev'));
    fireEvent.click(screen.getByTestId('map-place-pick-next'));
    expect(NAV.onStep.mock.calls).toEqual([[-1], [1]]);
  });

  it('dims the arrow at each end but keeps it focusable and inert (no wrapping, no focus lost to the page)', async () => {
    const { rerender } = await mount({
      stackNode: stageParts.slot, pickNav: { ...NAV, n: 1, canPrev: false },
    });
    const prev = screen.getByTestId('map-place-pick-prev');
    expect(prev).toHaveAttribute('aria-disabled', 'true');
    expect(prev).not.toBeDisabled();
    prev.focus();
    fireEvent.click(prev);
    expect(NAV.onStep).not.toHaveBeenCalled();
    expect(prev).toHaveFocus();
    expect(screen.getByTestId('map-place-pick-next')).not.toHaveAttribute('aria-disabled');

    await act(async () => {
      rerender(panel({ stackNode: stageParts.slot, pickNav: { ...NAV, n: 3, canNext: false } }));
    });
    const next = screen.getByTestId('map-place-pick-next');
    expect(next).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(next);
    expect(NAV.onStep).not.toHaveBeenCalled();
    expect(screen.getByTestId('map-place-pick-prev')).not.toHaveAttribute('aria-disabled');
  });

  it('announces the pick as it steps (a polite live region)', async () => {
    await mount({ stackNode: stageParts.slot, pickNav: NAV });

    expect(screen.getByTestId('map-place-pick-n')).toHaveAttribute('aria-live', 'polite');
  });

  it('names its arrows for assistive technology', async () => {
    await mount({ stackNode: stageParts.slot, pickNav: NAV });

    const group = screen.getByRole('group', { name: 'Ask picks' });
    expect(within(group).getByRole('button', { name: 'Previous pick' })).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Next pick' })).toBeInTheDocument();
  });

  it('shows beside Ask too (the panel at the map\'s edge, Ask visible), with the close button and no Back', async () => {
    await mount({ pickNav: NAV });

    expect(screen.getByTestId('map-place-pick-n')).toHaveTextContent('Pick 2 of 3');
    expect(screen.getByTestId('map-callout-close')).toBeInTheDocument();
    expect(screen.queryByTestId('map-place-back')).toBeNull();
  });

  it('is not drawn for a place that is not a pick', async () => {
    await mount({ stackNode: stageParts.slot, pickNav: null });

    expect(screen.queryByTestId('map-place-pick')).toBeNull();
  });
});

describe('the pan with Ask\'s column shared', () => {
  // The map is 1000px wide; a place at x=700 is under a 384px edge panel (clear area ends at 1000 - 384 - 60 = 556) but
  // nowhere near anything when the panel is over Ask instead.
  beforeEach(() => { currentMap.point = { x: 700, y: 300 }; });

  it('pans a place hidden under an edge panel', async () => {
    await mount({});
    expect(currentMap.panByCalls).toHaveLength(1);
  });

  it('does not pan the same place when the panel is stacked: nothing covers the map', async () => {
    await mount({ stackNode: stageParts.slot });
    expect(currentMap.panByCalls).toEqual([]);
  });

  it('still pans a place near the map\'s own edge while stacked', async () => {
    currentMap.point = { x: 990, y: 300 };
    await mount({ stackNode: stageParts.slot });
    expect(currentMap.panByCalls).toHaveLength(1);
    // The clear area is the whole map less the 60px margin, so the centre is x = 500.
    expect(currentMap.panByCalls[0][0]).toEqual([490, 0]);
  });

  it('edge to stacked never pans (the map keeps its whole width)', async () => {
    currentMap.point = { x: 300, y: 300 };
    const { rerender } = await mount({});
    expect(currentMap.panByCalls).toEqual([]);

    currentMap.point = { x: 700, y: 300 };
    await act(async () => { rerender(panel({ stackNode: stageParts.slot })); });
    await act(async () => { currentMap.fire('moveend'); });
    expect(currentMap.panByCalls).toEqual([]);
  });

  it('pans once when a panel that opened at the edge was stacked over Ask and comes back', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    currentMap.point = { x: 300, y: 300 };
    const { rerender } = await mount({});
    await act(async () => { rerender(panel({ stackNode: stageParts.slot })); });
    currentMap.point = { x: 700, y: 300 };

    await act(async () => { rerender(panel({})); });
    await act(async () => { vi.advanceTimersByTime(320); });

    expect(currentMap.panByCalls).toHaveLength(1);
  });

  it('stacked to the map\'s edge pans once, after the dock\'s resize has settled', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const { rerender } = await mount({ stackNode: stageParts.slot });
    expect(currentMap.panByCalls).toEqual([]);

    await act(async () => { rerender(panel({})); });
    // The dock is still resizing: a resize event now does not pan.
    await act(async () => { currentMap.fire('resize'); });
    expect(currentMap.panByCalls).toEqual([]);

    await act(async () => { vi.advanceTimersByTime(400); });
    expect(currentMap.panByCalls).toHaveLength(1);
    // The panel is now over the map: the clear area ends at 1000 - 384 - 60 = 556, so its centre is x = 308.
    expect(currentMap.panByCalls[0][0]).toEqual([392, 0]);

    // And only once.
    await act(async () => { currentMap.fire('moveend'); });
    await act(async () => { vi.advanceTimersByTime(400); });
    expect(currentMap.panByCalls).toHaveLength(1);
  });
});

/** Behaviour the split moves that no suite above watched. */
describe('the pan\'s obstacles, read from the map\'s chrome', () => {
  const rectOf = (left, top, width, height) => ({
    left, top, width, height, right: left + width, bottom: top + height,
  });
  /** A control in the chrome root (or Leaflet's corner, in the container) with a live box. */
  function addControl(attrs, rect, parent = currentMap.container.parentElement) {
    const node = document.createElement('div');
    Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, value));
    parent.appendChild(node);
    node.getBoundingClientRect = () => rect;
    return node;
  }
  /** The map's own box away from the page's corner, so container-relative offsets show. */
  const shiftMap = () => {
    currentMap.container.getBoundingClientRect = () => rectOf(100, 50, 1000, 600);
  };
  const inside = (node, testid) => {
    const child = document.createElement('div');
    child.setAttribute('data-testid', testid);
    node.appendChild(child);
    return child;
  };

  it.each([
    ['what hangs in the top-left chrome', (rect) => {
      const holder = addControl({ 'data-testid': 'wf-map-chrome-tl' }, rectOf(0, 0, 0, 0));
      inside(holder, 'x').getBoundingClientRect = () => rect;
    }],
    ['the window control', (rect) => addControl({ 'data-testid': 'wf-win-control' }, rect)],
    ['what hangs in the bottom-left chrome', (rect) => {
      const holder = addControl({ 'data-testid': 'wf-map-chrome-bl' }, rectOf(0, 0, 0, 0));
      inside(holder, 'x').getBoundingClientRect = () => rect;
    }],
  ])('pans a place out from under %s', async (_name, add) => {
    shiftMap();
    currentMap.point = { x: 300, y: 300 };
    add(rectOf(380, 340, 40, 40));

    await mount({});

    expect(currentMap.panByCalls).toHaveLength(1);
  });

  it.each([
    ['a left control', { 'data-testid': 'wf-win-control' }],
    ['a right control', { 'data-map-obstacle': 'toast', style: '--wf-toast-rest-right: 54px' }],
  ])('ignores %s that takes no room', async (_name, attrs) => {
    currentMap.point = { x: 300, y: 300 };
    addControl(attrs, rectOf(300, 300, 0, 0));
    currentMap.point = attrs['data-testid'] === 'wf-win-control' ? { x: 300, y: 300 } : { x: 550, y: 300 };

    await mount({});

    expect(currentMap.panByCalls).toEqual([]);
  });

  it.each([
    ['the scored toast', { 'data-map-obstacle': 'toast', style: '--wf-toast-rest-right: 54px' }, 54],
    ['the faded scored toast', { 'data-map-obstacle': 'toast-faded', style: '--wf-toast-rest-right: 54px' }, 54],
    ['Leaflet\'s corner', { class: 'leaflet-bottom leaflet-right' }, 0],
  ])('takes %s at its own resting offset and height', async (_name, attrs, base) => {
    shiftMap();
    const parent = base ? currentMap.container.parentElement : currentMap.container;
    addControl(attrs, rectOf(700, 340, 200, 40), parent);
    // Resting: it ends `base` left of the panel (1000 - 384 - base), at y 290..330 in the map.
    currentMap.point = { x: 1000 - 384 - base - 100, y: 310 };

    await mount({});

    expect(currentMap.panByCalls).toHaveLength(1);
  });
});

describe('the host and what survives its moves', () => {
  it('is one classed element, gone with the panel', async () => {
    const { unmount } = await mount({ stackNode: stageParts.slot });
    expect(screen.getByTestId('map-callout').parentElement).toHaveClass('wf-place-host');

    unmount();

    expect(stageParts.slot.querySelector('.wf-place-host')).toBeNull();
  });

  it('puts the scroll back where a browser drops it on a move', async () => {
    const { rerender } = await mount({});
    const scroller = screen.getByTestId('map-callout-scroll');
    scroller.scrollTop = 120;
    const append = stageParts.slot.appendChild.bind(stageParts.slot);
    vi.spyOn(stageParts.slot, 'appendChild').mockImplementation((node) => {
      const added = append(node);
      scroller.scrollTop = 0;
      return added;
    });

    await act(async () => { rerender(panel({ stackNode: stageParts.slot })); });

    expect(scroller.scrollTop).toBe(120);
  });

  it.each([
    ['at the map\'s edge the close button', false, 'map-callout-close'],
    ['over Ask the Back button', true, 'map-place-back'],
  ])('a window cell that leaves the row hands focus to %s', async (_name, over, survivor) => {
    const later = { ...SUNSET_EVENT, id: 'solar:later', date: '2026-06-16' };
    const at = over ? { stackNode: stageParts.slot } : {};
    const { rerender } = await mount({ ...at, evRows: [SUNSET_EVENT, later] });
    const cell = document.querySelector('[data-ev-id="solar:later"]');
    (cell.matches('button') ? cell : cell.querySelector('button')).focus();

    await act(async () => { rerender(panel({ ...at, evRows: [SUNSET_EVENT] })); });

    expect(screen.getByTestId(survivor)).toHaveFocus();
  });
});

describe('leaving the slot', () => {
  it('drops the delayed pan if the panel goes before the dock has settled', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    currentMap.point = { x: 700, y: 300 };
    const { rerender, unmount } = await mount({ stackNode: stageParts.slot });
    await act(async () => { rerender(panel({})); });

    unmount();
    await act(async () => { vi.advanceTimersByTime(400); });

    expect(currentMap.panByCalls).toEqual([]);
  });

  it('does not pan to the place Ask\'s camera took the view for', async () => {
    currentMap.point = { x: 800, y: 300 };

    await mount({ viewTakenRef: { current: LOCATION.name } });

    expect(currentMap.panByCalls).toEqual([]);
  });
});

describe('the Escape it answers', () => {
  it('is not taken while a composition is under way', async () => {
    const onBackToAsk = vi.fn();
    await mount({ stackNode: stageParts.slot, onBackToAsk });

    fireEvent.keyDown(screen.getByTestId('map-place-back'), { key: 'Escape', isComposing: true });

    expect(onBackToAsk).not.toHaveBeenCalled();
  });

  it('is marked answered, for the listeners that cannot be stopped', async () => {
    await mount({ stackNode: stageParts.slot });
    const back = screen.getByTestId('map-place-back');
    let press;
    back.addEventListener('keydown', (event) => { press = event; });

    fireEvent.keyDown(back, { key: 'Escape' });

    expect(escapeAnswered(press)).toBe(true);
  });
});

describe('what the panel hands its head and actions', () => {
  it('leaves the drive out of a past window\'s name line', async () => {
    const past = { ...SUNSET_EVENT, past: true };
    await mount({ event: past, driveMinutes: 95 });

    expect(screen.getByTestId('map-callout-head')).not.toHaveTextContent('1h 35');
  });

  it('measures the go link to the drive point the minutes were measured to', async () => {
    await mount({
      location: {
        ...LOCATION, drivePointName: 'Car park', drivePointLat: 55.7, drivePointLon: -1.8,
      },
      driveMinutes: 40,
      driveTo: 'Car park',
    });

    expect(screen.getByTestId('map-callout-go').getAttribute('href')).toContain('55.7');
  });

  it('draws the Lite viewline offer with the actions', async () => {
    await mount({ viewlineUpsell: { show: true, onDismiss: vi.fn(), mapPaneRef: { current: null } } });

    expect(within(screen.getByTestId('map-callout-actions')).getByTestId('viewline-upsell-chip')).toBeInTheDocument();
  });
});

describe('a place with no window', () => {
  const HIDE = { ...LOCATION, locationType: ['WILDLIFE'], forecastsByDate: new Map() };

  it('is drawn for a hide only when the map is in day mode', async () => {
    await mount({ location: HIDE, event: null });

    expect(screen.queryByTestId('map-callout')).toBeNull();
  });

  it('is not drawn for a place that is no hide, even in day mode', async () => {
    await mount({ event: null, dayMode: true });

    expect(screen.queryByTestId('map-callout')).toBeNull();
  });

  it('is not the day card for a hide that does have a window', async () => {
    await mount({ location: HIDE, dayMode: true });

    expect(screen.getByTestId('map-callout-verdict')).toBeInTheDocument();
  });
});

describe('Zoom to it on the docked panel', () => {
  it('floors a map that cannot say its zoom', async () => {
    currentMap = { ...makeMap(), getZoom: undefined, flyTo: vi.fn() };
    await mount({ event: { ...SUNSET_EVENT, past: true } });

    fireEvent.click(screen.getByTestId('map-callout-zoom'));

    expect(currentMap.flyTo).toHaveBeenCalledWith([LOCATION.lat, LOCATION.lon], 12.6);
  });
});

describe('what Ask closing under the panel must not lose', () => {
  /** A scroller as a browser has it: one that is out of the document, or has no box, reads 0. */
  function likeABrowser(scroller) {
    let top = 0;
    Object.defineProperty(scroller, 'scrollTop', {
      configurable: true,
      get: () => (scroller.isConnected ? top : 0),
      set: (next) => { top = next; },
    });
    return scroller;
  }
  const scrolledStacked = async () => {
    const view = await mount({ stackNode: stageParts.slot });
    const scroller = likeABrowser(screen.getByTestId('map-callout-scroll'));
    scroller.scrollTop = 120;
    fireEvent.scroll(scroller);
    return { ...view, scroller };
  };
  /** Ask closes: the dock, its slot and the panel's host in it have left the document before the panel hears. */
  const closeAsk = async (rerender, props = {}) => {
    stageParts.stage.remove();
    await act(async () => { rerender(panel(props)); });
  };

  it('keeps the write-up where it was when the slot leaves the document before the host moves', async () => {
    const { rerender, scroller } = await scrolledStacked();

    await closeAsk(rerender);

    expect(scroller.scrollTop).toBe(120);
  });

  it('is not told where the write-up is by another scroller in the panel', async () => {
    const { rerender, scroller } = await scrolledStacked();
    fireEvent.scroll(screen.getByTestId('map-callout-window-row'));

    await closeAsk(rerender);

    expect(scroller.scrollTop).toBe(120);
  });

  it('still starts another place at its top, after a move too', async () => {
    const { rerender, scroller } = await scrolledStacked();

    await act(async () => { rerender(panel({ stackNode: stageParts.slot, location: OTHER })); });
    expect(scroller.scrollTop).toBe(0);
    await closeAsk(rerender, { location: OTHER });

    expect(scroller.scrollTop).toBe(0);
  });
});

describe('focus inside the panel when the control holding it goes', () => {
  const stackUnder = async (rerender, props = {}) => {
    await act(async () => { rerender(panel({ stackNode: stageParts.slot, ...props })); });
  };

  it('goes from the close button to "Back to Ask" when the panel stacks', async () => {
    const { rerender } = await mount({});
    screen.getByTestId('map-callout-close').focus();

    await stackUnder(rerender);

    expect(screen.getByTestId('map-place-back')).toHaveFocus();
  });

  it('goes from "Back to Ask" to the close button when the panel returns to the edge', async () => {
    const { rerender } = await mount({ stackNode: stageParts.slot });
    screen.getByTestId('map-place-back').focus();

    stageParts.stage.remove();
    await act(async () => { rerender(panel({})); });

    expect(screen.getByTestId('map-callout-close')).toHaveFocus();
  });

  const ratings = {
    loaded: true, covers: () => true, canRate: true, mine: new Map(), saving: new Set(), saveError: new Set(),
    tagSaving: new Set(), tagSaveError: new Set(), rate: vi.fn(), rateTag: vi.fn(), clearSaveError: vi.fn(),
  };
  const PAST = { ...SUNSET_EVENT, past: true };
  const rated = (place) => ({
    ...place,
    forecastsByDate: new Map([[PAST.date, { sunset: { solarEventTime: '2020-01-01T20:10:00' } }]]),
  });
  const starred = { event: PAST, userRole: 'PRO_USER', ratings };
  const focusFirstStar = () => screen.getAllByTestId('outcome-rating-star')[0].focus();

  it('goes to the close button when the next place has no such control', async () => {
    const { rerender } = await mount({ ...starred, location: rated(LOCATION) });
    focusFirstStar();

    await act(async () => { rerender(panel({ ...starred, location: OTHER })); });

    expect(screen.queryAllByTestId('outcome-rating-star')).toEqual([]);
    expect(screen.getByTestId('map-callout-close')).toHaveFocus();
  });

  it('goes to the close button, not to another star, from the fourth star when the place changes', async () => {
    const { rerender } = await mount({ ...starred, location: rated(LOCATION) });
    screen.getAllByTestId('outcome-rating-star')[3].focus();

    await act(async () => { rerender(panel({ ...starred, location: rated(OTHER) })); });

    expect(screen.getByTestId('map-callout-close')).toHaveFocus();
  });

  it('stays on the very control among several of a kind when the slot leaves the document', async () => {
    const { rerender } = await mount({ ...starred, location: rated(LOCATION), stackNode: stageParts.slot });
    const second = screen.getAllByTestId('outcome-rating-star')[1];
    second.focus();

    stageParts.stage.remove();
    await act(async () => { rerender(panel({ ...starred, location: rated(LOCATION) })); });

    expect(second).toHaveFocus();
  });

  it('is not fetched back after focus left the panel and was then dropped', async () => {
    const { rerender } = await mount({});
    screen.getByTestId('map-callout-close').focus();
    const chip = document.body.appendChild(document.createElement('button'));
    chip.focus();
    chip.blur();

    await stackUnder(rerender);

    expect(document.body).toHaveFocus();
  });

  it('is left alone when something else dropped it and the panel then changes', async () => {
    const { rerender } = await mount({});
    const close = screen.getByTestId('map-callout-close');
    close.focus();
    close.blur();

    await act(async () => { rerender(panel({ driveMinutes: 30 })); });

    expect(document.body).toHaveFocus();
  });

  it('is not moved while the window itself has no focus', async () => {
    const { rerender } = await mount({});
    screen.getByTestId('map-callout-close').focus();
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);

    await stackUnder(rerender);

    expect(document.body).toHaveFocus();
    hasFocus.mockRestore();
  });

  it('is still kept after a second press on the control that already had it', async () => {
    const { rerender } = await mount({});
    const close = screen.getByTestId('map-callout-close');
    close.focus();
    // No new focus event follows a press on the focused control.
    fireEvent.pointerDown(close.querySelector('svg'));

    await stackUnder(rerender);

    expect(screen.getByTestId('map-place-back')).toHaveFocus();
  });

  it('is left alone after a press on something in the panel that takes no focus', async () => {
    const { rerender } = await mount({});
    const close = screen.getByTestId('map-callout-close');
    close.focus();
    fireEvent.pointerDown(screen.getByTestId('map-callout-head'));
    close.blur();

    await stackUnder(rerender);

    expect(document.body).toHaveFocus();
  });

  it('goes on to the close button when the same control can no longer take it', async () => {
    const { rerender } = await mount({ ...starred, location: rated(LOCATION), stackNode: stageParts.slot });
    const second = screen.getAllByTestId('outcome-rating-star')[1];
    second.focus();
    // A browser drops focus from a control as it is disabled.
    second.blur();
    second.disabled = true;

    stageParts.stage.remove();
    await act(async () => { rerender(panel({ ...starred, location: rated(LOCATION) })); });

    expect(screen.getByTestId('map-callout-close')).toHaveFocus();
  });

  it('is never taken from outside the panel', async () => {
    const { rerender } = await mount({});
    screen.getByTestId('map-callout-close').focus();
    // A control of the map's own, not in Ask's body (which the panel does take focus from, being about to cover it).
    const chip = document.body.appendChild(document.createElement('button'));
    chip.focus();

    await stackUnder(rerender);

    expect(chip).toHaveFocus();
  });

  it('is left alone once the reader has pressed somewhere else', async () => {
    const { rerender } = await mount({});
    screen.getByTestId('map-callout-close').focus();
    fireEvent.pointerDown(document.body);
    screen.getByTestId('map-callout-close').blur();

    await stackUnder(rerender);

    expect(document.body).toHaveFocus();
  });
});

