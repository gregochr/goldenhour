/**
 * The best bet on arrival (Fell F5g): a plain window door opens the window's served best place selected in the place
 * panel on a tablet or desktop, never on a phone and never over a door that names a place of its own.
 *
 * What breaks if these fail: a Glance card opens an empty map when the server named a best place; the map opens a place
 * over a place the door named (a Find or Ask pick, a card that names a location); a phone opens a sheet unasked; focus
 * jumps into the panel; or the arrival writes history (so Back would close the selection instead of the view).
 */
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { screen, fireEvent, act } from '@testing-library/react';
import { createCoverStore } from '../context/AskPlaceSlotContext.jsx';
import { mapViewState } from './mapViewMocks.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import {
  TODAY, TOMORROW, CARD, REGION_CARD, DAYS, cardsByKey, heatProp,
} from './mapViewGlanceFixtures.js';
import { buildRegionVerdictIndex } from '../utils/mapVerdict.js';
import { windowKey } from '../utils/windowKeys.js';

const screenValue = vi.hoisted(() => ({ current: null }));
vi.mock('../context/MapScreenContext.jsx', () => ({ useMapScreen: () => screenValue.current }));
/** What the pin-door camera was last handed, and whether the panel was up when its target first arrived. */
const fitTarget = vi.hoisted(() => ({
  current: null, wouldDock: null, openOnArrival: null, key: null,
}));
vi.mock('../components/map/camera/FitBoundsController.jsx', () => ({
  default: ({ target, panelWouldDock, placePanelOpen }) => {
    if (!target) return null;
    if (target.key !== fitTarget.key) { fitTarget.key = target.key; fitTarget.openOnArrival = placePanelOpen; }
    fitTarget.current = target;
    fitTarget.wouldDock = panelWouldDock;
    return null;
  },
}));
/** Ask's place slot: null with no dock, as everywhere but the last describe. */
const askSlot = vi.hoisted(() => ({ current: null }));
vi.mock('../context/AskPlaceSlotContext.jsx', async (importOriginal) => ({
  ...(await importOriginal()), useAskPlaceSlot: () => askSlot.current,
}));
/** The Ask camera's one callback this file plays: "the view has been taken". */
const askCamera = vi.hoisted(() => ({ onTakeView: null }));
vi.mock('../components/map/AskCameraController.jsx', () => ({
  default: ({ onTakeView }) => { askCamera.onTakeView = onTakeView; return null; },
}));

const { renderMap } = installGlanceHooks();

/** A plain window door: a Glance card or a lane, naming no place, region, lens, night, warning or topic. */
const WINDOW_DOOR = {
  source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET', region: null, minRating: null, limitMinutes: null,
  locationName: null,
};
const selected = () => screen.queryByTestId('probe-callout-name')?.textContent ?? null;

beforeEach(() => {
  screenValue.current = {
    open: true, publishRoute: vi.fn(), publishHeader: vi.fn(), publishEscape: vi.fn(), publishStep: vi.fn(),
  };
});

describe('the best bet on arrival, tablet and desktop', () => {
  it('opens the window\'s served best place when the door names none', async () => {
    await renderMap({ planHandoff: WINDOW_DOOR });
    expect(selected()).toBe('Wastwater');
  });

  it('selects by the pick\'s id when it carries one', async () => {
    const pick = { ...CARD.pick, locationName: 'Not on the roster', locationId: 2 };
    await renderMap({ planHandoff: WINDOW_DOOR, windowCardsByKey: cardsByKey({ ...CARD, pick }) });
    expect(selected()).toBe('Tynemouth');
  });

  it('waits for the window\'s card, then opens', async () => {
    const view = await renderMap({ planHandoff: WINDOW_DOOR, windowCardsByKey: new Map() });
    expect(selected()).toBeNull();
    await view.again({ windowCardsByKey: cardsByKey() });
    expect(selected()).toBe('Wastwater');
  });

  it('moves no focus and writes no history: the route is the one a chip press publishes', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    anchor.focus();
    await renderMap({ planHandoff: WINDOW_DOOR });
    expect(selected()).toBe('Wastwater');
    expect(document.activeElement).toBe(anchor);
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    // The view's address follows the selection through the pane's own publication (Wastwater is location 3).
    expect(screenValue.current.publishRoute).toHaveBeenLastCalledWith({
      date: TODAY, eventType: 'SUNSET', locationId: 3,
    });
    push.mockRestore();
    replace.mockRestore();
    anchor.remove();
  });

  it.each([
    ['a place of its own (a card that names a location)', { locationName: 'Bamburgh' }, 'Bamburgh'],
    ['a region', { region: 'The Lakes' }, null],
    ['a spot set', { focusNames: ['Kelso'] }, null],
    ['a Coming up topic', { topicType: 'INVERSION' }, null],
    ['a night', { night: { kind: 'aurora', date: TODAY } }, null],
    ['a warning\'s places', { warnFilter: { warningId: 'a', regionId: null } }, null],
    ['a filter lens', { filterAction: 'SEASCAPE' }, null],
  ])('never opens over a door that names %s', async (_name, extra, expected) => {
    await renderMap({ planHandoff: { ...WINDOW_DOOR, ...extra } });
    expect(selected()).toBe(expected);
  });

  it('opens nothing for a door that is not a plan door (an in-place window change)', async () => {
    await renderMap({ planHandoff: { ...WINDOW_DOOR, source: 'map' } });
    expect(selected()).toBeNull();
  });

  // The door drops the last door's place (one-place-card-plan.md §6), so the window's best opens in its stead.
  it('replaces the place an earlier door selected with the window\'s best', async () => {
    const view = await renderMap({ planHandoff: null });
    await view.again({ planHandoff: { ...WINDOW_DOOR, locationName: 'Bamburgh', nonce: 2 } });
    expect(selected()).toBe('Bamburgh');
    await view.again({ planHandoff: { ...WINDOW_DOOR, nonce: 3 } });
    expect(selected()).toBe('Wastwater');
  });

  it.each([
    ['a Lite reader (no pick)', cardsByKey({ ...CARD, pick: null })],
    ['a pick that names a region only (the neighbour guard)', cardsByKey(REGION_CARD)],
    ['a pick whose place is not on the roster', cardsByKey({ ...CARD, pick: { ...CARD.pick, locationName: 'Gone' } })],
    ['a window with no card', new Map()],
  ])('opens nothing for %s', async (_name, windowCardsByKey) => {
    await renderMap({ planHandoff: WINDOW_DOOR, windowCardsByKey });
    expect(selected()).toBeNull();
  });

  it('opens nothing on a window that is not the door\'s own', async () => {
    await renderMap({ planHandoff: { ...WINDOW_DOOR, eventType: 'SUNRISE' } });
    expect(selected()).toBeNull();
  });
});

describe('a reader who picks the dropped place again while the best bet is still waiting', () => {
  it('keeps their place when the window\'s card lands', async () => {
    const view = await renderMap({ planHandoff: null });
    await view.again({ planHandoff: { ...WINDOW_DOOR, locationName: 'Bamburgh', nonce: 2 } });
    const door = { ...WINDOW_DOOR, nonce: 3 };
    await view.again({ planHandoff: door, windowCardsByKey: new Map() });
    expect(selected()).toBeNull();
    await view.again({
      planHandoff: door, windowCardsByKey: new Map(), findPick: { kind: 'place', id: 1, name: 'Bamburgh', nonce: 1 },
    });
    expect(selected()).toBe('Bamburgh');

    await view.again({ planHandoff: door, windowCardsByKey: cardsByKey() });

    expect(selected()).toBe('Bamburgh');
  });
});

describe('a best bet whose card lands late', () => {
  it.each([
    ['pressed', () => fireEvent.pointerDown(document.body)],
    ['typed', () => fireEvent.keyDown(document.body, { key: 'a' })],
  ])('does not open once the reader has %s anything while it waited', async (_how, touch) => {
    const view = await renderMap({ planHandoff: WINDOW_DOOR, windowCardsByKey: new Map() });
    await act(async () => { touch(); });

    await view.again({ windowCardsByKey: cardsByKey() });

    expect(selected()).toBeNull();
  });

  it.each([
    ['a wheel zoom over the map', (map) => fireEvent.wheel(map)],
    ['a press its target keeps to itself', () => {
      const outside = document.body.appendChild(document.createElement('button'));
      outside.addEventListener('pointerdown', (e) => e.stopPropagation());
      fireEvent.pointerDown(outside);
      outside.remove();
    }],
  ])('does not open after %s', async (_how, touch) => {
    const { container, ...view } = await renderMap({ planHandoff: WINDOW_DOOR, windowCardsByKey: new Map() });
    await act(async () => { touch(container.querySelector('.wf-map-tab')); });

    await view.again({ windowCardsByKey: cardsByKey() });

    expect(selected()).toBeNull();
  });

  it.each([
    ['a page scroll away from the map', () => fireEvent.wheel(document.body)],
    ['a modifier key alone', () => ['Shift', 'Control', 'Alt', 'Meta']
      .forEach((key) => fireEvent.keyDown(document.body, { key }))],
  ])('still opens after %s', async (_how, touch) => {
    const view = await renderMap({ planHandoff: WINDOW_DOOR, windowCardsByKey: new Map() });
    await act(async () => { touch(); });

    await view.again({ windowCardsByKey: cardsByKey() });

    expect(selected()).toBe('Wastwater');
  });

  it('does not open when the map first draws with the reader already typing outside it (Ask)', async () => {
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();

    await renderMap({ planHandoff: WINDOW_DOOR });

    expect(selected()).toBeNull();
    expect(document.activeElement).toBe(field);
    field.remove();
  });

  it('still opens for a press made before its door arrived', async () => {
    const view = await renderMap({ planHandoff: null });
    await act(async () => { fireEvent.pointerDown(document.body); });
    await view.again({ planHandoff: WINDOW_DOOR, windowCardsByKey: new Map() });

    await view.again({ planHandoff: WINDOW_DOOR, windowCardsByKey: cardsByKey() });

    expect(selected()).toBe('Wastwater');
  });

  it('gives the next door its own chance', async () => {
    const view = await renderMap({ planHandoff: WINDOW_DOOR, windowCardsByKey: new Map() });
    await act(async () => { fireEvent.pointerDown(document.body); });

    await view.again({ planHandoff: { ...WINDOW_DOOR, nonce: 2 }, windowCardsByKey: cardsByKey() });

    expect(selected()).toBe('Wastwater');
  });
});

/** The Escape ladder the view publishes (one press, one layer): true when it closed a layer. */
const pressEscape = async () => {
  let closed;
  await act(async () => { closed = screenValue.current.publishEscape.mock.calls.at(-1)[0](); });
  return closed;
};

describe('the arrival selection is not a layer the reader opened', () => {
  it('lets the first Escape through to the view, and keeps the place open', async () => {
    await renderMap({ planHandoff: WINDOW_DOOR });
    expect(selected()).toBe('Wastwater');
    expect(await pressEscape()).toBe(false);
    expect(selected()).toBe('Wastwater');
  });

  it('is an ordinary layer once the reader touches the map', async () => {
    const { container } = await renderMap({ planHandoff: WINDOW_DOOR });
    await act(async () => { fireEvent.pointerDown(container.querySelector('.wf-map-tab')); });
    expect(await pressEscape()).toBe(true);
    expect(selected()).toBeNull();
  });

  it('is an ordinary layer once the reader picks another place', async () => {
    const view = await renderMap({ planHandoff: WINDOW_DOOR });
    await view.again({ planHandoff: { ...WINDOW_DOOR, locationName: 'Bamburgh', nonce: 2 } });
    expect(selected()).toBe('Bamburgh');
    expect(await pressEscape()).toBe(true);
  });
});

describe('a Find pick of the place the arrival had already opened', () => {
  it('makes it the reader\'s own: the first Escape closes the place, not the view', async () => {
    const view = await renderMap({ planHandoff: WINDOW_DOOR });
    await view.again({ findPick: { kind: 'place', id: 3, name: 'Wastwater', nonce: 1 } });
    expect(selected()).toBe('Wastwater');

    expect(await pressEscape()).toBe(true);

    expect(selected()).toBeNull();
  });
});

describe('the arrival happens once per door', () => {
  it('does not reopen after the reader closed it and the view re-rendered', async () => {
    const { container, ...view } = await renderMap({ planHandoff: WINDOW_DOOR });
    await act(async () => { fireEvent.pointerDown(container.querySelector('.wf-map-tab')); });
    expect(await pressEscape()).toBe(true);
    await view.again({});
    expect(selected()).toBeNull();
  });

  it('does not open after a phone widens to a desktop', async () => {
    mapViewState.isMobile = true;
    const view = await renderMap({ planHandoff: WINDOW_DOOR });
    mapViewState.isMobile = false;
    await view.again({});
    expect(selected()).toBeNull();
  });
});

describe('the best bet on arrival, phone', () => {
  it('opens nothing: the reader opens the best place, whose sheet carries the reason', async () => {
    mapViewState.isMobile = true;
    await renderMap({ planHandoff: WINDOW_DOOR });
    expect(selected()).toBeNull();
  });
});

// The best bet is selected when the window's card lands, which can be after an answer has already framed its picks.
describe('the arrival after the Ask camera has taken the view', () => {
  const takenName = () => mapViewState.viewTakenRef?.current ?? null;

  it('is selected, and marked as not to be panned to', async () => {
    const view = await renderMap({ planHandoff: WINDOW_DOOR, windowCardsByKey: new Map() });
    act(() => askCamera.onTakeView());
    await view.again({ windowCardsByKey: cardsByKey() });
    expect(selected()).toBe('Wastwater');
    expect(takenName()).toBe('Wastwater');
  });

  it('is not marked when nothing took the view', async () => {
    const view = await renderMap({ planHandoff: WINDOW_DOOR, windowCardsByKey: new Map() });
    await view.again({ windowCardsByKey: cardsByKey() });
    expect(selected()).toBe('Wastwater');
    expect(takenName()).toBeNull();
  });

  it('is not marked for a later door than the one the view was taken from', async () => {
    const view = await renderMap({ planHandoff: WINDOW_DOOR, windowCardsByKey: new Map() });
    act(() => askCamera.onTakeView());
    await view.again({ planHandoff: { ...WINDOW_DOOR, nonce: 2 }, windowCardsByKey: cardsByKey() });
    expect(selected()).toBe('Wastwater');
    expect(takenName()).toBeNull();
  });
});

// The door's fit can run before the best bet's selection opens the panel, so the door says a place will open and the
// view says, when the fit runs, whether its panel would dock.
describe('a pin door tells its fit whether a place will open', () => {
  const PINS = { ...WINDOW_DOOR, focusPoints: [[55.61, -1.71], [54.44, -3.3]] };
  const opens = () => fitTarget.current.opensPlace;
  /** A dock on screen with its slot, as `useAskPlaceSlotOffer` hands it out. */
  const dockSlot = () => ({
    node: document.body.appendChild(document.createElement('div')),
    band: 'desktop',
    cover: createCoverStore(),
    pickRef: { current: null },
    backRef: { current: null },
    placeOpenRef: { current: false },
  });

  beforeEach(() => {
    Object.assign(fitTarget, {
      current: null, wouldDock: null, openOnArrival: null, key: null,
    });
    askSlot.current = null;
  });
  afterEach(() => {
    askSlot.current = null;
    delete document.documentElement.clientWidth;
  });

  it('says so when the card picks a place, and the panel would dock', async () => {
    await renderMap({ planHandoff: PINS });
    expect(opens()).toBe(true);
    expect(fitTarget.wouldDock).toBe(true);
  });

  it('says not when no place will open (a Lite reader has no pick)', async () => {
    await renderMap({ planHandoff: PINS, windowCardsByKey: cardsByKey({ ...CARD, pick: null }) });
    expect(opens()).toBe(false);
  });

  it('never docks on a phone', async () => {
    mapViewState.isMobile = true;
    await renderMap({ planHandoff: PINS });
    expect(fitTarget.wouldDock).toBe(false);
  });

  it('says so over a place kept from before, which the door drops for the best bet', async () => {
    const view = await renderMap({ planHandoff: { ...WINDOW_DOOR, locationName: 'Tynemouth' } });
    await view.again({ planHandoff: { ...PINS, nonce: 2, focusPoints: [[55.61, -1.71]] } });
    expect(selected()).toBe('Wastwater');
    expect(opens()).toBe(true);
  });

  // The pane is still hidden in the commit that applies a door on every reopen, and the fit waits for it.
  it('decides stacked or docked when the pane shows, not when the door applies', async () => {
    askSlot.current = dockSlot();
    const view = await renderMap({ planHandoff: PINS, panelShown: false });
    expect(opens()).toBe(true);
    expect(fitTarget.wouldDock).toBe(true);

    await view.again({ panelShown: true });

    expect(fitTarget.wouldDock).toBe(false);
    askSlot.current.node.remove();
  });

  it('does not count Ask while the map view is closed', async () => {
    screenValue.current.open = false;
    askSlot.current = dockSlot();
    await renderMap({ planHandoff: PINS });
    expect(fitTarget.wouldDock).toBe(true);
    askSlot.current.node.remove();
  });

  it('docks beside Ask where both fit', async () => {
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1920 });
    askSlot.current = dockSlot();
    await renderMap({ planHandoff: PINS });
    expect(fitTarget.wouldDock).toBe(true);
    askSlot.current.node.remove();
  });

  // A window door's home-and-place fit needs no such word: its place is selected in the same batch as its target.
  it('has its panel up as the home-and-place target arrives', async () => {
    await renderMap({
      planHandoff: { ...WINDOW_DOOR, locationName: 'Wastwater', frame: 'home-and-place' },
      homeCoords: { lat: 54.9, lon: -1.6 },
    });
    expect(fitTarget.current.maxZoom).toBeDefined();
    expect(fitTarget.openOnArrival).toBe(true);
  });
});

// Written before the move (mapview-split-plan.md M16): what the arrival does besides opening the place.
const SUNRISE_CARD = { ...CARD, key: windowKey(TODAY, 'SUNRISE'), targetType: 'SUNRISE' };
const WAITING = { planHandoff: WINDOW_DOOR, windowCardsByKey: new Map() };
const press = (testId) => act(async () => { fireEvent.click(screen.getByTestId(testId)); });
const mapTab = (container) => container.querySelector('.wf-map-tab');

describe('the arrival while the window card is still on its way', () => {
  it('opens when the card alone arrives, with everything else as it was', async () => {
    // Every input the event rows are built from held to one object, so the cards are the only thing that changes.
    const stable = {
      heat: heatProp(), regionVerdictIndex: buildRegionVerdictIndex(DAYS), forecastDates: [TODAY, TOMORROW],
    };
    const view = await renderMap({ ...stable, ...WAITING });
    await view.again({ windowCardsByKey: cardsByKey() });
    expect(selected()).toBe('Wastwater');
  });

  it('opens when the map reaches the door\'s window a render after the door', async () => {
    const cards = cardsByKey(SUNRISE_CARD);
    await renderMap({ planHandoff: { ...WINDOW_DOOR, eventType: 'SUNRISE' }, windowCardsByKey: cards });
    expect(selected()).toBe('Wastwater');
  });

  it('leaves the reader\'s own pick made in the meantime', async () => {
    const view = await renderMap(WAITING);
    await act(async () => { mapViewState.labelProps.onSelect('Bamburgh'); });
    await view.again({ windowCardsByKey: cardsByKey() });
    expect(selected()).toBe('Bamburgh');
  });

  it('stays given up when the reader picked a place and closed it again before the card landed', async () => {
    const view = await renderMap(WAITING);
    await act(async () => { mapViewState.labelProps.onSelect('Bamburgh'); });
    await pressEscape();
    await view.again({ windowCardsByKey: cardsByKey() });
    expect(selected()).toBeNull();
  });

  it('is given up once the reader has stepped off the window, even if they step back', async () => {
    const view = await renderMap(WAITING);
    await press('wf-win-prev');
    await press('wf-win-next');
    await view.again({ windowCardsByKey: cardsByKey() });
    expect(selected()).toBeNull();
  });
});

describe('what makes the arrival selection the reader\'s own', () => {
  it.each([
    ['a key pressed in the map', (node) => fireEvent.keyDown(node, { key: 'Tab' })],
    ['focus moving into the map', (node) => fireEvent.focusIn(node)],
    ['a press that a control inside the map stops from bubbling', (node) => {
      const control = node.appendChild(document.createElement('button'));
      control.addEventListener('pointerdown', (e) => e.stopPropagation());
      fireEvent.pointerDown(control);
    }],
  ])('counts %s', async (_name, touch) => {
    const { container } = await renderMap({ planHandoff: WINDOW_DOOR });
    await act(async () => { touch(mapTab(container)); });
    expect(await pressEscape()).toBe(true);
  });

  it.each([
    ['a press outside the map', () => fireEvent.pointerDown(document.body)],
    ['the Escape key itself', (node) => fireEvent.keyDown(node, { key: 'Escape' })],
  ])('does not count %s', async (_name, touch) => {
    const { container } = await renderMap({ planHandoff: WINDOW_DOOR });
    await act(async () => { touch(mapTab(container)); });
    expect(await pressEscape()).toBe(false);
    expect(selected()).toBe('Wastwater');
  });

  it('counts the same place opened again after another door closed it', async () => {
    const view = await renderMap({ planHandoff: WINDOW_DOOR });
    await view.again({ planHandoff: { ...WINDOW_DOOR, region: 'The Lakes', nonce: 2 } });
    expect(selected()).toBeNull();
    await view.again({ planHandoff: { ...WINDOW_DOOR, locationName: 'Wastwater', nonce: 3 } });
    expect(await pressEscape()).toBe(true);
  });

  it('stops listening to the page when the map goes', async () => {
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    const { unmount } = await renderMap({ planHandoff: WINDOW_DOOR });
    // The one listener put on all three events, in the capture phase.
    const captured = (type) => added.mock.calls.filter(([t, , capture]) => t === type && capture === true).map((c) => c[1]);
    const listener = captured('focusin').find((fn) => captured('pointerdown').includes(fn) && captured('keydown').includes(fn));
    expect(listener).toBeTypeOf('function');
    unmount();
    for (const type of ['pointerdown', 'keydown', 'focusin', 'wheel']) {
      expect(removed).toHaveBeenCalledWith(type, listener, true);
    }
    added.mockRestore();
    removed.mockRestore();
  });
});
