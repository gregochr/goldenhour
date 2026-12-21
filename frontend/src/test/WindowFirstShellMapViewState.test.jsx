import React, { useEffect } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen, waitFor,
} from '@testing-library/react';
import { useMapScreen } from '../context/MapScreenContext.jsx';
import { resetViewport } from './askViewport.js';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import {
  matrixCtx, renderAskShell, shellCtx, TODAY,
} from './askShellHarness.jsx';
import { WHITBY, settings } from './askFixtures.js';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { __inspectForTests } from '../utils/dialogHistory.js';
import * as mapMotion from '../utils/mapMotion.js';
import { cancelAskTypeahead } from '../utils/askTypeahead.js';
import { openMapView, registerMapDoor } from './shellMapDoor.js';

/**
 * The map view's state in the shell (`shell-app-split-plan.md` W7a), through the real shell: the view opening, a
 * location sheet opened over it, Back closing the sheet and then the view, where focus lands at each step, and the
 * `#map/...` url the view's layer carries. Characterisation: written against the code before `useMapViewState`
 * took the state out of the shell, and unchanged by the move.
 */
vi.mock('../api/askApi.js', async (original) => ({
  ...(await original()),
  getReady: vi.fn(), ask: vi.fn(), getAskSettings: vi.fn(),
}));
import { getAskSettings, getReady } from '../api/askApi.js';
import { readyResponse } from './askFixtures.js';
vi.mock('../api/almanacApi.js', () => import('./askTypeaheadHelpers.js').then((m) => m.almanacMock()));

const seen = vi.hoisted(() => ({ dock: null }));
vi.mock('../components/ask/AskDock.jsx', () => ({
  default: (props) => {
    seen.dock = props;
    return <div data-testid="ask-dock-stub" />;
  },
}));

vi.setConfig({ testTimeout: 30000 });

const ROUTE_URL = `#map/${TODAY}/sunset/5`;

/** The pane the view mounts: it publishes the header and the route, as `MapView` does. */
function StubPane() {
  const mapScreen = useMapScreen();
  useEffect(() => {
    mapScreen?.publishHeader({
      title: 'Tonight Sunset', titleDate: null, verdictLabel: 'Worth it', best: null, confidence: 'HIGH',
    });
    mapScreen?.publishRoute({ date: TODAY, eventType: 'SUNSET', locationId: 5 });
  }, [mapScreen]);
  return <div data-testid="map-pane-stub">pane</div>;
}

let browser;
const layers = () => __inspectForTests().layers;
const doorButton = () => screen.getByRole('button', { name: 'door' });
const mapView = () => screen.getByRole('region', { name: /Tonight Sunset/ });
const mapIsOpen = () => {
  const node = screen.queryByTestId('map-screen');
  return node != null && !node.hasAttribute('hidden');
};
const sheet = () => screen.queryByRole('dialog', { name: /the next \d+ windows?/ });

/** Mounts the shell with the pane and a door outside it, the opener whose node focus returns to. */
function mount(props = {}) {
  const view = renderAskShell({
    width: 1280,
    ctx: matrixCtx(),
    props: {
      locations: [{ id: WHITBY, name: 'Whitby' }],
      mapPane: <StubPane />,
      onOpenMapTab: vi.fn(),
      forecastDates: [TODAY],
      registerOpenMap: registerMapDoor,
      ...props,
    },
  });
  const door = render(<button type="button" onClick={() => openMapView()}>door</button>);
  return { ...view, unmountDoor: door.unmount };
}

async function openView() {
  doorButton().focus();
  await act(async () => { fireEvent.click(doorButton()); });
  await browser.settle();
}

/** The callout's handoff, which opens the location sheet: `inPlan` takes the view down, otherwise the view stays. */
async function handOff(view, inPlan) {
  await act(async () => {
    view.rerenderShell({
      locationSheetHandoff: {
        id: WHITBY, name: 'Whitby', regionName: null, inPlan, nonce: 1,
      },
    });
  });
}

/** The callout's peek route: a sheet on top of the view, the view staying behind it. */
async function openSheetOverView(view) {
  await handOff(view, false);
  await screen.findByRole('dialog', { name: /the next \d+ windows?/ });
  await browser.settle();
}

/** The shell with the view open and a sheet over it. */
async function mountWithSheetOverView() {
  const view = mount();
  await openView();
  await openSheetOverView(view);
  return view;
}

const backTwice = async () => {
  await browser.back();
  await browser.back();
};

/** The shell with the view open, then its pane withdrawn. */
async function mountThenWithdrawPane() {
  const view = mount();
  await openView();
  await act(async () => { view.rerenderShell({ mapPane: null }); });
  await browser.settle();
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.resetAllMocks();
  getReady.mockResolvedValue(readyResponse());
  getAskSettings.mockResolvedValue(settings());
  browser = installBackBrowser();
});

afterEach(() => {
  cleanup();
  // The stub dock never takes the typeahead the shell starts when the dock opens.
  cancelAskTypeahead();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetViewport();
  uninstallBackBrowser();
});

describe('opening the map view', () => {
  it('shows the view as a region named for the window, with the screen under it inert', async () => {
    mount();
    expect(screen.queryByTestId('map-screen')).toBeNull();
    await openView();
    expect(mapView().getAttribute('role')).toBe('region');
    expect(mapIsOpen()).toBe(true);
    expect(screen.getByTestId('window-first-shell-col').hasAttribute('inert')).toBe(true);
  });

  it('moves focus to the view\'s title, which carries tabIndex -1', async () => {
    mount();
    await openView();
    expect(document.activeElement).toBe(screen.getByTestId('map-screen-title'));
    expect(document.activeElement.getAttribute('tabindex')).toBe('-1');
  });

  it('writes the pane\'s route to the view\'s layer url', async () => {
    mount();
    await openView();
    expect(layers()).toBe(1);
    expect(browser.win.location.hash).toBe(ROUTE_URL);
  });
});

describe('a location sheet over the map view', () => {
  it('opens as a second layer while the view stays open behind it', async () => {
    await mountWithSheetOverView();
    expect(sheet()).toBeInTheDocument();
    expect(mapIsOpen()).toBe(true);
    expect(layers()).toBe(2);
  });

  it('leaves the view\'s url on the address', async () => {
    await mountWithSheetOverView();
    expect(browser.win.location.hash).toBe(ROUTE_URL);
  });

  it('is closed first by Back, with the view still open', async () => {
    await mountWithSheetOverView();
    await browser.back();
    expect(sheet()).toBeNull();
    expect(mapIsOpen()).toBe(true);
    expect(layers()).toBe(1);
    expect(browser.win.location.hash).toBe(ROUTE_URL);
  });

  it('hands focus back to the view\'s title when Back closes the sheet', async () => {
    await mountWithSheetOverView();
    await browser.back();
    expect(document.activeElement).toBe(screen.getByTestId('map-screen-title'));
  });

  it('is followed by a second Back that closes the view and clears the url', async () => {
    await mountWithSheetOverView();
    await backTwice();
    expect(mapIsOpen()).toBe(false);
    expect(layers()).toBe(0);
    expect(browser.win.location.hash).toBe('');
  });

  it('returns focus to the door that opened the view when the second Back closes it', async () => {
    await mountWithSheetOverView();
    await backTwice();
    expect(document.activeElement).toBe(doorButton());
  });
});

describe('closing the map view with no sheet', () => {
  it('returns focus to This week\'s heading when the opener has left the screen', async () => {
    const { unmountDoor } = mount();
    await openView();
    act(() => { unmountDoor(); });
    await browser.back();
    expect(mapIsOpen()).toBe(false);
    expect(document.activeElement).toBe(screen.getByTestId('this-week-heading'));
  });
});

describe('a view whose pane goes away', () => {
  it('is let go when the shell loses its map pane', async () => {
    await mountThenWithdrawPane();
    expect(mapIsOpen()).toBe(false);
  });

  it('gives the screen back its interaction when the shell loses its map pane', async () => {
    await mountThenWithdrawPane();
    expect(screen.getByTestId('window-first-shell-col').hasAttribute('inert')).toBe(false);
  });

  it('is let go when Operations opens over it', async () => {
    const view = mount();
    await openView();
    await act(async () => {
      view.rerenderShell({ operationsOpen: true, operationsPane: <div data-testid="operations-stub">ops</div> });
    });
    await browser.settle();
    expect(mapIsOpen()).toBe(false);
    expect(screen.getByTestId('operations-stub')).toBeInTheDocument();
  });

  it('stays open under an Operations pane that is not showing', async () => {
    const view = mount();
    await openView();
    await act(async () => {
      view.rerenderShell({ operationsOpen: false, operationsPane: <div data-testid="operations-stub">ops</div> });
    });
    expect(mapIsOpen()).toBe(true);
  });

  it('keeps the pane mounted after the view closes', async () => {
    mount();
    await openView();
    await browser.back();
    expect(screen.getByTestId('map-pane-stub')).toBeInTheDocument();
  });

  it('mounts no pane before the first open', () => {
    mount();
    expect(screen.queryByTestId('map-pane-stub')).toBeNull();
  });
});

describe('the note under the view\'s header', () => {
  const passed = { date: '2026-10-04', eventType: 'SUNRISE', locationId: WHITBY };

  it('says the window has passed when a load-time address names one', async () => {
    mount({ loadMapRoute: passed, onLoadMapRouteHandled: vi.fn() });
    await act(async () => {});
    expect(screen.getByTestId('screen-note')).toHaveTextContent('That sunrise has passed');
  });

  it('is cleared by its dismiss button', async () => {
    mount({ loadMapRoute: passed, onLoadMapRouteHandled: vi.fn() });
    await act(async () => {});
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Dismiss this note' })); });
    expect(screen.queryByTestId('screen-note')).toBeNull();
  });

  it('goes when the view closes', async () => {
    mount({ loadMapRoute: passed, onLoadMapRouteHandled: vi.fn() });
    await act(async () => {});
    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-close')); });
    await browser.settle();
    expect(screen.queryByTestId('screen-note')).toBeNull();
  });
});

describe('a load-time address', () => {
  it('opens the view with no layer until the first gesture', async () => {
    mount({ loadMapRoute: { date: TODAY, eventType: 'SUNSET', locationId: WHITBY }, onLoadMapRouteHandled: vi.fn() });
    await act(async () => {});
    expect(mapIsOpen()).toBe(true);
    expect(layers()).toBe(0);
  });

  it('pushes its layer on the first gesture', async () => {
    mount({ loadMapRoute: { date: TODAY, eventType: 'SUNSET', locationId: WHITBY }, onLoadMapRouteHandled: vi.fn() });
    await act(async () => {});
    await act(async () => { fireEvent.click(document.body); });
    await browser.settle();
    expect(layers()).toBe(1);
  });
});

describe('the screen\'s focus targets, as the shell hands them on', () => {
  const pressSlash = () => act(async () => { fireEvent.keyDown(document.body, { key: '/' }); });

  it('hands the Ask dock the view\'s title as its fallback while the view is open', async () => {
    mount();
    await waitFor(() => expect(screen.getByTestId('ask-field')).toBeEnabled());
    await openView();
    await pressSlash();
    await screen.findByTestId('ask-dock-stub');
    expect(seen.dock.fallbackFocus()).toBe(screen.getByTestId('map-screen-title'));
  });

  it('hands the Ask dock This week\'s heading as its fallback while the view is closed', async () => {
    mount();
    await waitFor(() => expect(screen.getByTestId('ask-field')).toBeEnabled());
    await act(async () => { fireEvent.click(screen.getByTestId('ask-field')); });
    await screen.findByTestId('ask-dock-stub');
    expect(seen.dock.fallbackFocus()).toBe(screen.getByTestId('this-week-heading'));
  });

  it('lands on This week\'s heading when a sheet the callout opened over the screen closes', async () => {
    const view = mount();
    await openView();
    await handOff(view, true);
    await screen.findByRole('dialog', { name: /the next \d+ windows?/ });
    await browser.settle();
    await browser.back();
    expect(document.activeElement).toBe(screen.getByTestId('this-week-heading'));
  });

  it('asks for focus on This week\'s heading in the frame after Open in Plan takes the view down', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback) => { callback(); return 0; });
    const view = mount();
    await openView();
    const onFocus = vi.fn();
    screen.getByTestId('this-week-heading').addEventListener('focus', onFocus);
    await handOff(view, true);
    expect(onFocus).toHaveBeenCalledTimes(1);
  });

  it('moves no focus to the door when the callout\'s Open in Plan takes the view down', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 0);
    const view = mount();
    await openView();
    await handOff(view, true);
    await browser.settle();
    expect(doorButton()).not.toHaveFocus();
  });
});

describe('after a morph', () => {
  /** Presses the door with the transition held: returns its request, so the test runs `update` and `onDone` itself. */
  async function pressDoorHeld() {
    const held = {};
    vi.spyOn(mapMotion, 'openWithMotion').mockImplementationOnce((request) => { held.request = request; });
    mount();
    await act(async () => { fireEvent.click(doorButton()); });
    return held;
  }

  it('puts focus on the view\'s title when nothing holds it', async () => {
    const held = await pressDoorHeld();
    act(() => { held.request.update(); });
    act(() => { document.activeElement.blur(); });
    expect(document.activeElement).toBe(document.body);
    act(() => { held.request.onDone(); });
    expect(document.activeElement).toBe(screen.getByTestId('map-screen-title'));
  });

  it('leaves focus where it is when the view is not open', async () => {
    const held = await pressDoorHeld();
    act(() => { held.request.onDone(); });
    expect(document.activeElement).toBe(document.body);
  });
});

describe('the origin button in the view\'s header', () => {
  it('puts focus on the title before the away origin is undone', async () => {
    const setOrigin = vi.fn();
    const view = mount();
    vi.spyOn(briefingContext, 'useWindowFirstBriefing')
      .mockReturnValue(shellCtx({ ...matrixCtx(), origin: { id: 'lakes', name: 'Lake District', baseName: 'Keswick' }, setOrigin }));
    act(() => { view.rerenderShell({}); });
    await openView();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Plan from home again' })); });
    expect(setOrigin).toHaveBeenCalledExactlyOnceWith(null);
    expect(document.activeElement).toBe(screen.getByTestId('map-screen-title'));
  });
});
