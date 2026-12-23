import { openMapView, pressMenuRow, registerMapDoor } from './shellMapDoor.js';
import React, { useCallback, useRef, useState } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen, waitFor, within,
} from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import { AskProvider, useAsk } from '../context/AskContext.jsx';
import { useMapScreen } from '../context/MapScreenContext.jsx';
import { GuideProvider } from '../context/GuideContext.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { resetViewport, installViewport } from './askViewport.js';
import {
  MAP_PANE, OPERATIONS_PANE, matrixCtx, shellCtx, TODAY,
} from './askShellHarness.jsx';
import {
  NOW, readyResponse, SALTBURN, settings, WHITBY,
} from './askFixtures.js';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { __inspectForTests } from '../utils/dialogHistory.js';
import { favouritesValue } from './favouritesKit.jsx';
import { FavouritesContext } from '../context/FavouritesContext.jsx';

/**
 * Find everywhere (find-and-favourites-plan.md F1): the masthead door and ⌘K / Ctrl K on every tab, and what a
 * pick does on each — through the REAL shell, with Ask and the guide mounted around it the way `App` mounts them.
 *
 * <p>⚠️ <b>How a refusal is asserted.</b> Two ways, never one, as `AskShellKey.test.jsx` does it:
 * {@code defaultPrevented} is the observable where the key's default IS the rule (a ⌘K a refusal leaves must still
 * reach the browser), and the absence of Find is asserted only next to a control — the same press, with the refusal
 * lifted, DOES open it. An absence alone is what a key that was never wired also produces.
 */
vi.mock('../api/almanacApi.js', () => ({
  ALMANAC_DAYS: 90,
  getAlmanac: vi.fn().mockResolvedValue({
    builtFor: '2026-10-05', bands: null, counts: null, conditions: [], entries: [],
  }),
}));
vi.mock('../api/askApi.js', async (original) => {
  const real = await original();
  return {
    ...real, getReady: vi.fn(), ask: vi.fn(), getAskSettings: vi.fn(),
  };
});
import { getAskSettings, getReady } from '../api/askApi.js';
vi.mock('../api/areasApi.js', () => ({ fetchAreaDirectory: vi.fn(), fetchAreaOutlook: vi.fn() }));
import { fetchAreaDirectory, fetchAreaOutlook } from '../api/areasApi.js';

/** Holds a sheet's chunk "pending" on demand: the real component, unless its flag is up. */
const held = vi.hoisted(() => ({ area: false, place: false }));
vi.mock('../components/AreaSheet.jsx', async (original) => {
  const { default: Real } = await original();
  return {
    default: (props) => {
      if (held.area) throw new Promise(() => {});
      return <Real {...props} />;
    },
  };
});
vi.mock('../components/LocationFourDaySheet.jsx', async (original) => {
  const real = await original();
  const Real = real.default;
  return {
    ...real,
    default: (props) => {
      if (held.place) throw new Promise(() => {});
      return <Real {...props} />;
    },
  };
});

// The first test to open a lazy chunk pays for fetching it.
vi.setConfig({ testTimeout: 30000 });

let b;
/** A favourites value for the Rig to provide, or null for none. */
let favouritesCtx = null;

const settle = async () => {
  await act(async () => {
    for (let i = 0; i < 2; i += 1) {
      await new Promise((resolve) => { setTimeout(resolve, 5); });
      b.flush();
    }
  });
};
const back = async () => {
  b.userBack();
  await settle();
};

const REGION = {
  id: 7, name: 'North York Moors & Coast', baseName: 'Whitby', baseLat: 54.48, baseLon: -0.61,
};
const findButton = () => screen.getByTestId('window-first-search');
const find = () => screen.queryByTestId('plan-search-panel');
const input = () => screen.getByTestId('plan-search-input');
const sheet = () => screen.queryByTestId('location-sheet');
/** The screen is what is showing: the map view is closed or was never opened. */
const expectScreen = () => expect(screen.queryByTestId('map-screen')?.hasAttribute('hidden') ?? true).toBe(true);

/** The shell under the guide and Ask providers, with the screen it reports handed to the guide, as `App` does. */
function Rig({ shellProps }) {
  const closeRef = useRef(null);
  const [current, setCurrent] = useState('plan');
  const closeDialogs = useCallback(() => closeRef.current?.(), []);
  const register = useCallback((fn) => { closeRef.current = fn; }, []);
  const shell = (
    <WindowFirstShell registerOpenMap={registerMapDoor}
      {...{ locations: [], onShowOnMap: vi.fn(), onSignOut: vi.fn(), onOpenSettings: vi.fn() }}
      {...{ onScreenChange: setCurrent, registerCloseDialogs: register }}
      {...shellProps}
    />
  );
  const tree = (
    <GuideProvider closeShellDialogs={closeDialogs} activeScreen={current}>
      <AskProvider>{shell}</AskProvider>
    </GuideProvider>
  );
  // Your places (F4): a favourites value is provided only when a test asks for one, as `App` provides it for a Pro or
  // Lite reader; with none, the shell runs as it did before favourites.
  return favouritesCtx ? <FavouritesContext.Provider value={favouritesCtx}>{tree}</FavouritesContext.Provider> : tree;
}

/** The matrix context, plus the region records and the `setOrigin` a region pick reaches for. */
const findCtx = (extra = {}) => ({
  ...matrixCtx(), regions: [REGION], setOrigin: vi.fn(), origin: null, ...extra,
});

function mount({
  width = 1280, ctx = findCtx(), props = {}, askSettings = settings(),
} = {}) {
  installViewport(width);
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(shellCtx(ctx));
  if (askSettings !== false) getAskSettings.mockResolvedValue(askSettings);
  const view = render(<Rig shellProps={props} />);
  return { ...view, ctx, rerenderShell: (next) => view.rerender(<Rig shellProps={{ ...props, ...next }} />) };
}

/** Presses ⌘K (or Ctrl K, or anything else asked for) and returns the event, so a test can read `defaultPrevented`. */
function chord(init = { metaKey: true }, target = document) {
  const press = new KeyboardEvent('keydown', {
    key: 'k', bubbles: true, cancelable: true, ...init,
  });
  fireEvent(target, press);
  return press;
}

async function expectActs() {
  const press = chord();
  expect(press.defaultPrevented).toBe(true);
  expect(await screen.findByTestId('plan-search-panel')).toBeInTheDocument();
  // The panel is in the DOM, but `Modal` attaches its document-level Escape listener in a passive effect that React
  // flushes a task later: a key pressed in between is silently dropped (the CI flake on #2030). Flush it here, as
  // `ready()` does for the key handler, so every caller may act on the open panel at once.
  await act(async () => {});
}

function expectRefused(press) {
  expect(press.defaultPrevented).toBe(false);
  expect(find()).toBeNull();
}

/** The Find button has rendered (the matrix is lazy), and the key handler's effect has run. */
async function ready() {
  await screen.findByTestId('wf-heat-strip');
  await act(async () => {});
}

async function type(text) {
  await screen.findByTestId('plan-search-panel');
  fireEvent.change(input(), { target: { value: text } });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  vi.resetAllMocks();
  getReady.mockResolvedValue(readyResponse());
  getAskSettings.mockResolvedValue(settings());
  fetchAreaDirectory.mockResolvedValue([]);
  fetchAreaOutlook.mockResolvedValue([]);
  b = installBackBrowser();
  favouritesCtx = null;
  held.area = false;
  held.place = false;
});

afterEach(() => {
  cleanup();
  uninstallBackBrowser();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.querySelectorAll('[data-foreign-dialog]').forEach((node) => node.remove());
  document.querySelectorAll('[data-stray-field]').forEach((node) => node.remove());
  resetViewport();
});

describe('⌘K / Ctrl K — the guard matrix', () => {
  it('opens Find with ⌘K and with Ctrl K, and takes the key from the browser', async () => {
    mount();
    await ready();
    await expectActs();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(find()).toBeNull());

    const press = chord({ ctrlKey: true });
    expect(press.defaultPrevented).toBe(true);
    expect(await screen.findByTestId('plan-search-panel')).toBeInTheDocument();
  });

  it.each([
    ['a phone width, where Ask has no dock and so no `/`', { width: 390 }],
    ['a LITE reader, whose Ask is a locked door', { ctx: findCtx({ isPro: false, isLiteUser: true }) }],
    ['Ask down (its settings request failed)', { askSettings: false, down: true }],
    ['Ask off on the server', { askSettings: { ...settings(), enabled: false } }],
  ])('⚠️ is live at %s — it is not `askKeyRefused`', async (_label, options) => {
    const { down, ...rest } = options;
    if (down) getAskSettings.mockRejectedValue(new Error('network'));
    mount(rest);
    await ready();
    await expectActs();
  });

  it('closes on a second press, ahead of every refusal — focus is in Find\'s own field by then', async () => {
    mount();
    await ready();
    await expectActs();
    await settle();
    expect(document.activeElement).toBe(input());

    const press = chord({ metaKey: true }, input());

    expect(press.defaultPrevented).toBe(true);
    await waitFor(() => expect(find()).toBeNull());
  });

  it('⚠️ a second press does NOT close Find while the guide\'s modal is stacked above it', async () => {
    mount();
    await ready();
    await expectActs();
    await settle();
    pressMenuRow('masthead-menu-guide');
    // With Find standing the guide opens as a modal over it (the stacked protocol), which is this rule's case.
    expect(await screen.findByTestId('guide-dialog')).toBeInTheDocument();

    const press = chord({ metaKey: true });

    expect(press.defaultPrevented).toBe(false);
    expect(find()).not.toBeNull();
    expect(screen.queryByTestId('guide-dialog')).not.toBeNull();
  });

  it('⚠️ ignores an auto-repeating key: a held chord opens Find once and never toggles it', async () => {
    mount();
    await ready();
    expectRefused(chord({ metaKey: true, repeat: true }));

    await expectActs();
    const held = chord({ metaKey: true, repeat: true }, input());
    expect(held.defaultPrevented).toBe(false);
    expect(find()).not.toBeNull();
  });

  it('⚠️ is refused in a field the reader is typing in, and the browser keeps the key', async () => {
    mount();
    await ready();
    const stray = document.createElement('input');
    stray.setAttribute('data-stray-field', '');
    document.body.appendChild(stray);

    expectRefused(chord({ metaKey: true }, stray));

    stray.remove();
    await expectActs();
  });

  it('⚠️ is refused over a dialog this shell does not own — the settings modal, the postcode prompt', async () => {
    mount();
    await ready();
    const foreign = document.createElement('div');
    foreign.setAttribute('role', 'dialog');
    foreign.setAttribute('data-foreign-dialog', '');
    document.body.appendChild(foreign);

    expectRefused(chord());

    foreign.remove();
    await expectActs();
  });

  it.each([
    ['plain K', { }],
    ['Shift', { metaKey: true, shiftKey: true }],
    ['Alt', { ctrlKey: true, altKey: true }],
  ])('leaves %s to the browser', async (_label, init) => {
    mount();
    await ready();
    expectRefused(chord(init));
    await expectActs();
  });

  it('⚠️ is refused while the next-days sheet is up (two layers already), and the control opens it again', async () => {
    mount();
    await ready();
    await expectActs();
    await type('whitby');
    fireEvent.click(screen.getByRole('option', { name: /Whitby/ }));
    await screen.findByTestId('location-sheet');
    await settle();

    expectRefused(chord());
    expect(sheet()).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(sheet()).toBeNull());
    await expectActs();
  });

  it('is live on the screen and the Map, and refused on Operations (a pick there would mean nothing)', async () => {
    const { rerenderShell } = mount({ props: { mapPane: MAP_PANE, operationsPane: OPERATIONS_PANE } });
    await ready();

    fireEvent.click(screen.getByTestId('further-ahead-jump'));
    await act(async () => { await Promise.resolve(); });
    await expectActs();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(find()).toBeNull());

    openMapView();
    await expectActs();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(find()).toBeNull());
    // The view is the base layer under Find: close it before moving to Operations (its screen is inert while it is up).
    fireEvent.click(screen.getByTestId('map-screen-close'));

    rerenderShell({ operationsOpen: true });
    expectRefused(chord());
    expect(screen.queryByTestId('window-first-search')).toBeNull();
  });
});

describe('the Find button', () => {
  it('is refused under the same two-layer rule: a sheet up, no third layer', async () => {
    mount();
    await ready();
    fireEvent.click(findButton());
    await type('whitby');
    fireEvent.click(screen.getByRole('option', { name: /Whitby/ }));
    await screen.findByTestId('location-sheet');
    await settle();
    const layers = __inspectForTests().layers;

    fireEvent.click(findButton());
    await settle();

    expect(find()).toBeNull();
    expect(__inspectForTests().layers).toBe(layers);
  });

  it('closes the Map\'s menus when it opens: the shell says so through onFindOpenChange', async () => {
    const onFindOpenChange = vi.fn();
    mount({ props: { mapPane: MAP_PANE, onFindOpenChange } });
    await ready();
    expect(onFindOpenChange).toHaveBeenLastCalledWith(false);

    fireEvent.click(findButton());
    await screen.findByTestId('plan-search-panel');
    expect(onFindOpenChange).toHaveBeenLastCalledWith(true);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(find()).toBeNull());
    expect(onFindOpenChange).toHaveBeenLastCalledWith(false);
  });
});

describe('what a pick does on This week (unchanged)', () => {
  it('a place opens its next-days sheet, a region plans from it', async () => {
    const ctx = findCtx();
    mount({ ctx });
    await ready();

    fireEvent.click(findButton());
    await type('whitby');
    fireEvent.click(screen.getByRole('option', { name: /Whitby/ }));
    expect(await screen.findByTestId('location-sheet')).toBeInTheDocument();
    expectScreen();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(sheet()).toBeNull());

    fireEvent.click(findButton());
    await type('north york');
    fireEvent.click(screen.getByRole('option', { name: /North York Moors/ }));
    expect(ctx.setOrigin).toHaveBeenCalledWith(REGION);
  });
});

describe('what a pick does with Further ahead on the screen (one-screen-plan.md O2: it is the same screen)', () => {
  const toComingUp = async (ctx = findCtx(), props = {}) => {
    mount({ ctx, props });
    await ready();
    // Coming up is a door onto Further ahead, the bottom section of the Plan pane: Find is offered there as everywhere.
    fireEvent.click(screen.getByTestId('further-ahead-jump'));
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(findButton());
    await screen.findByTestId('plan-search-panel');
    return ctx;
  };

  it('⚠️ a place opens its sheet on the screen, and Find closes behind it', async () => {
    await toComingUp();
    await type('whitby');

    fireEvent.click(screen.getByRole('option', { name: /Whitby/ }));

    expect(await screen.findByTestId('location-sheet')).toBeInTheDocument();
    expectScreen();
    expect(find()).toBeNull();
  });

  it('closing that sheet leaves focus on a real control, never on the body', async () => {
    await toComingUp();
    await type('whitby');
    fireEvent.click(screen.getByRole('option', { name: /Whitby/ }));
    await screen.findByTestId('location-sheet');
    await settle();

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(sheet()).toBeNull());
    expect(document.activeElement).not.toBe(document.body);
  });

  it('a window opens the map view on it (the view\'s own Back layer is the way back)', async () => {
    const onOpenMapTab = vi.fn();
    await toComingUp(findCtx(), { mapPane: MAP_PANE, onOpenMapTab });

    fireEvent.click(screen.getAllByRole('option', { name: /Tonight/ })[0]);

    expect(onOpenMapTab).toHaveBeenCalledTimes(1);
    expect(onOpenMapTab.mock.calls[0][0]).toMatchObject({ kind: 'event', inPlace: false });
    expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
  });

  it('a region plans from it and leaves the reader on the screen', async () => {
    const ctx = await toComingUp();
    await type('north york');

    fireEvent.click(screen.getByRole('option', { name: /North York Moors/ }));

    expect(ctx.setOrigin).toHaveBeenCalledWith(REGION);
    expectScreen();
  });
});

describe('what a pick does on the Map', () => {
  const toMap = async ({ ctx = findCtx(), props = {} } = {}) => {
    const onFindOnMap = vi.fn();
    const onOpenMapTab = vi.fn();
    mount({ ctx, props: { mapPane: MAP_PANE, onFindOnMap, onOpenMapTab, ...props } });
    await ready();
    openMapView();
    fireEvent.click(findButton());
    await screen.findByTestId('plan-search-panel');
    return { ctx, onFindOnMap, onOpenMapTab };
  };

  it('⚠️ a place goes to the Map\'s own channel — no sheet, no tab move, no origin', async () => {
    const { ctx, onFindOnMap } = await toMap();
    await type('whitby');

    fireEvent.click(screen.getByRole('option', { name: /Whitby/ }));

    expect(onFindOnMap).toHaveBeenCalledWith({ kind: 'location', id: WHITBY, name: 'Whitby' });
    expect(sheet()).toBeNull();
    expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
    expect(ctx.setOrigin).not.toHaveBeenCalled();
    expect(find()).toBeNull();
  });

  it('⚠️ a region is a pan and a frame: the Map\'s channel, and never `setOrigin`', async () => {
    const { ctx, onFindOnMap } = await toMap();
    await type('north york');
    const row = screen.getByRole('option', { name: /North York Moors/ });
    // Worded for the map, and never refused for a reason that only an origin move has.
    expect(row).toHaveTextContent('Frame on the map');

    fireEvent.click(row);

    expect(onFindOnMap).toHaveBeenCalledWith({ kind: 'region', name: 'North York Moors & Coast' });
    expect(ctx.setOrigin).not.toHaveBeenCalled();
  });

  it('a region with no base town, or the one planned from, is still pickable on the Map', async () => {
    const baseless = { ...REGION, baseName: null, baseLat: null, baseLon: null };
    const { onFindOnMap } = await toMap({ ctx: findCtx({ regions: [baseless], origin: { id: 7, name: baseless.name, baseName: 'Whitby' } }) });
    await type('north york');

    fireEvent.click(screen.getByRole('option', { name: /North York Moors/ }));

    expect(onFindOnMap).toHaveBeenCalledWith({ kind: 'region', name: 'North York Moors & Coast' });
  });

  it('a window selects that window on the map, in place — the door\'s in-place form', async () => {
    const { onOpenMapTab } = await toMap({ props: { forecastDates: [TODAY] } });

    fireEvent.click(screen.getAllByRole('option', { name: /Tonight/ })[0]);

    expect(onOpenMapTab).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'event', date: TODAY, eventType: 'SUNSET', inPlace: true,
    }));
    expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
  });

  it('⚠️ offers no window the map\'s control cannot reach (a date outside forecastDates)', async () => {
    await toMap({ props: { forecastDates: ['2026-12-25'] } });

    expect(screen.queryAllByRole('option', { name: /Tonight/ })).toHaveLength(0);
  });

  it('words a place for the map', async () => {
    await toMap();
    await type('whitby');
    expect(screen.getByRole('option', { name: /Whitby/ })).toHaveTextContent('Show on map');
  });
});

describe('a Find pick and a waiting Ask pick (whichever was pressed later wins)', () => {
  let ask$;
  let overtaken;
  /** The map pane's stand-in: what it would read to know whether a choice has been overtaken. */
  function Probe() {
    const ask = useAsk();
    const overtakenNonce = useMapScreen()?.askOvertaken ?? null;
    React.useEffect(() => { ask$ = ask; overtaken = overtakenNonce; });
    return null;
  }
  const isOvertaken = () => overtaken !== null && ask$.selectionNonce <= overtaken;

  const PICKS = [
    ['a place', 'whitby', /Whitby/],
    ['a region', 'north york', /North York Moors/],
    ['an area', 'hadrian', /^Hadrian's Wall/],
  ];

  beforeEach(() => {
    fetchAreaDirectory.mockResolvedValue([{
      id: 1, name: "Hadrian's Wall", kind: 'NAMED', aliases: [], regionId: null, regionName: null, locationIds: [WHITBY],
    }]);
  });

  /** The map view opened once (so the pane is mounted) and, for This week, closed again; then a pick is chosen. */
  async function choose({ onTheMap }) {
    mount({ props: { mapPane: <Probe />, onFindOnMap: vi.fn() } });
    await ready();
    openMapView();
    if (!onTheMap) {
      fireEvent.click(screen.getByTestId('map-screen-close'));
      await settle();
    }
    await waitFor(() => expect(ask$.availability).toBe('on'));
    act(() => ask$.openReady(readyResponse().questions[0]));
    await waitFor(() => expect(ask$.pickCards.length).toBeGreaterThan(0));
    act(() => ask$.selectPick(1));
    expect(isOvertaken()).toBe(false);
  }

  async function findAndPick(query, option) {
    fireEvent.click(findButton());
    await screen.findByTestId('plan-search-panel');
    await settle();
    fireEvent.change(input(), { target: { value: query } });
    fireEvent.click(screen.getByRole('option', { name: option }));
  }

  it.each(PICKS)('%s picked over the map overtakes it', async (_what, query, option) => {
    await choose({ onTheMap: true });

    await findAndPick(query, option);

    expect(isOvertaken()).toBe(true);
  });

  it.each(PICKS)('%s picked on This week does not', async (_what, query, option) => {
    await choose({ onTheMap: false });

    await findAndPick(query, option);

    expect(find()).toBeNull();
    expect(isOvertaken()).toBe(false);
  });

  it('an Ask pick made after a Find pick is not overtaken', async () => {
    await choose({ onTheMap: true });
    await findAndPick('whitby', /Whitby/);

    act(() => ask$.selectPick(1));

    expect(isOvertaken()).toBe(false);
  });
});

describe('Back and focus', () => {
  it('Back closes Find on every tab it is offered on', async () => {
    mount({ props: { mapPane: MAP_PANE } });
    await ready();
    for (const name of ['This week', 'Further ahead']) {
      if (name === 'Further ahead') fireEvent.click(screen.getByTestId('further-ahead-jump'));
      await act(async () => { await Promise.resolve(); });
      fireEvent.click(findButton());
      await screen.findByTestId('plan-search-panel');
      await settle();
      expect(__inspectForTests().layers).toBe(1);

      await back();

      await waitFor(() => expect(find()).toBeNull());
      expect(__inspectForTests().layers).toBe(0);
    }
    // In the map view Find is layer 2 over the view's own base layer: Back closes Find, then the view.
    openMapView();
    await settle();
    fireEvent.click(screen.getByTestId('map-screen-find'));
    await screen.findByTestId('plan-search-panel');
    await settle();
    expect(__inspectForTests().layers).toBe(2);
    await back();
    await waitFor(() => expect(find()).toBeNull());
    expect(__inspectForTests().layers).toBe(1);
    expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
    await back();
    expect(__inspectForTests().layers).toBe(0);
    expect(screen.getByTestId('map-screen')).toHaveAttribute('hidden');
  });

  it('⚠️ a ⌘K open has no focused trigger, so closing returns focus to the Find button, not <body>', async () => {
    mount();
    await ready();
    expect(document.activeElement).toBe(document.body);
    await expectActs();

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(find()).toBeNull());
    expect(document.activeElement).toBe(findButton());
  });

  it('⚠️ a sheet a pick opened returns focus to the Find button when it closes', async () => {
    mount();
    await ready();
    await expectActs();
    await type('whitby');
    fireEvent.click(screen.getByRole('option', { name: /Whitby/ }));
    await screen.findByTestId('location-sheet');
    await settle();

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(sheet()).toBeNull());
    expect(document.activeElement).toBe(findButton());
  });
});

describe('areas in Find (F2)', () => {
  const SALTBURN_SPOT = {
    id: SALTBURN, name: 'Saltburn', lat: 54.58, lng: -0.97, regionName: 'North York Moors & Coast',
    rid: 'North York Moors & Coast', skySubject: true, bortleClass: 3, scores: [5],
  };
  const WALL = {
    id: 1, name: "Hadrian's Wall", kind: 'NAMED', aliases: ['Roman Wall'], regionId: null, regionName: null,
    locationIds: [WHITBY, SALTBURN],
  };
  const TYNEDALE = {
    id: 2, name: "Hadrian's Wall & Tynedale", kind: 'SUB_REGION', aliases: [], regionId: 3, regionName: 'North East',
    locationIds: [WHITBY],
  };
  const areaSheet = () => screen.queryByTestId('area-sheet');
  const areaCtx = (extra = {}) => {
    const base = findCtx();
    return {
      ...base,
      heatSpots: [...base.heatSpots, SALTBURN_SPOT],
      effectiveReachById: shellCtx().reachById,
      // Whitby is rated 4 for tonight; Saltburn has no row at all.
      scoreRows: [{
        locationId: WHITBY, locationName: 'Whitby', date: TODAY, targetType: 'SUNSET', rating: 4,
      }],
      ...extra,
    };
  };

  beforeEach(() => {
    fetchAreaDirectory.mockResolvedValue([WALL, TYNEDALE]);
    fetchAreaOutlook.mockResolvedValue([{
      areaId: 1,
      windows: [{
        date: TODAY, targetType: 'SUNSET', ratedMembers: 1, totalMembers: 2, gatedMembers: 1, topRating: 4, topLocationId: WHITBY,
      }],
    }]);
  });

  /** Opens Find on the tab already showing, waits for the directory, and types. */
  const findArea = async (query) => {
    fireEvent.click(findButton());
    await screen.findByTestId('plan-search-panel');
    await settle();
    fireEvent.change(input(), { target: { value: query } });
  };
  const pickWall = () => fireEvent.click(screen.getByRole('option', { name: /^Hadrian's Wall(?! &)/ }));
  const openWall = async (props = {}, ctx = areaCtx()) => {
    mount({ ctx, props });
    await ready();
    await findArea('hadrian');
    pickWall();
    await screen.findByTestId('area-sheet');
    await settle();
  };

  it('fetches nothing until Find first opens, then the directory and the outlook', async () => {
    mount({ ctx: areaCtx() });
    await ready();
    expect(fetchAreaDirectory).not.toHaveBeenCalled();

    fireEvent.click(findButton());
    await screen.findByTestId('plan-search-panel');

    expect(fetchAreaDirectory).toHaveBeenCalledTimes(1);
    expect(fetchAreaOutlook).toHaveBeenCalledTimes(1);
  });

  it('lists both areas under an Areas heading, never merged, and the row carries its figure and window', async () => {
    mount({ ctx: areaCtx() });
    await ready();
    await findArea('hadrian');

    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.getAttribute('data-kind'))).toEqual(['area', 'area']);
    expect(options[0]).toHaveTextContent("Hadrian's Wall");
    expect(within(options[0]).getByTestId('plan-search-sub').textContent)
      .toBe('Named area2 spots1 rated1 outside your picks');
    expect(options[0]).toHaveTextContent('4★');
    expect(options[0]).toHaveTextContent('Tonight Sunset');
    expect(within(options[1]).getByTestId('plan-search-sub').textContent).toBe('Sub-region1 spot');
    expect(screen.getByRole('group', { name: 'Areas' })).toBeInTheDocument();
  });

  it('⚠️ finds an area by its alias, and by a one-letter slip', async () => {
    mount({ ctx: areaCtx() });
    await ready();
    await findArea('roman wall');
    expect(screen.getByRole('option', { name: /Hadrian's Wall/ })).toHaveTextContent('also Roman Wall');

    fireEvent.change(input(), { target: { value: 'hadrain' } });
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('⚠️ a failed directory leaves Find working for places, windows and regions', async () => {
    fetchAreaDirectory.mockRejectedValue(new Error('network'));
    mount({ ctx: areaCtx() });
    await ready();
    await findArea('whitby');

    expect(screen.getByRole('option', { name: /Whitby/ })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Areas' })).toBeNull();
  });

  describe('while a sheet\'s chunk is still pending', () => {
    it('⚠️ Escape cancels the area sheet and, after a ⌘K open, puts focus on the Find button', async () => {
      held.area = true;
      mount({ ctx: areaCtx() });
      await ready();
      expect(document.activeElement).toBe(document.body);
      await expectActs();
      await settle();
      fireEvent.change(input(), { target: { value: 'hadrian' } });
      pickWall();
      await settle();
      expect(screen.getByTestId('area-sheet-fallback')).toHaveAccessibleName("Hadrian's Wall");
      expect(document.activeElement).toBe(document.body);

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(screen.queryByTestId('area-sheet-fallback')).toBeNull();
      expect(document.activeElement).toBe(findButton());
    });

    it('⚠️ Escape cancels a place sheet loading over an open area sheet, which comes back live', async () => {
      await openWall();
      held.place = true;

      fireEvent.click(screen.getAllByTestId('area-sheet-spot')[0]);
      await settle();
      expect(screen.getByTestId('location-sheet-fallback')).toBeInTheDocument();
      expect(areaSheet()).toHaveAttribute('inert');

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(screen.queryByTestId('location-sheet-fallback')).toBeNull();
      expect(areaSheet()).not.toHaveAttribute('inert');
      expect(areaSheet()).toHaveAttribute('aria-modal', 'true');
    });
  });

  describe('on This week', () => {
    it('a pick opens the area sheet with its spots, closes Find, and a Escape returns focus to the Find button', async () => {
      await openWall();

      expect(find()).toBeNull();
      expect(screen.getByTestId('area-sheet-title')).toHaveTextContent("Hadrian's Wall");
      expect(screen.getByTestId('area-sheet-meta')).toHaveTextContent('Named area, 2 spots, 50 min to 1h 35min drive');
      // The rated spot first, with its own best window (the sheet stays open after Find has closed, so its ratings
      // must not depend on Find being open); then the unrated one.
      const spotRows = screen.getAllByTestId('area-sheet-spot');
      expect(spotRows.map((row) => row.textContent)).toEqual([
        expect.stringContaining('Whitby'), expect.stringContaining('Saltburn'),
      ]);
      expect(spotRows[0]).toHaveTextContent('4★ Tonight Sunset');
      expect(spotRows[1]).toHaveTextContent('Not rated');
      expectScreen();

      fireEvent.keyDown(document, { key: 'Escape' });

      await waitFor(() => expect(areaSheet()).toBeNull());
      expect(document.activeElement).toBe(findButton());
    });

    it('⚠️ Back closes it, one layer per press', async () => {
      await openWall();
      expect(__inspectForTests().layers).toBe(1);

      await back();

      expect(areaSheet()).toBeNull();
      expect(__inspectForTests().layers).toBe(0);
    });

    it('⚠️ a spot opens that place\'s sheet over it, two deep: one Escape takes the top layer only', async () => {
      await openWall();

      fireEvent.click(screen.getAllByTestId('area-sheet-spot')[1]);
      await screen.findByTestId('location-sheet');
      await settle();

      expect(areaSheet()).toBeInTheDocument();
      expect(__inspectForTests().layers).toBe(2);
      // The lower layer is inert and no longer claims to be the modal.
      expect(areaSheet()).not.toHaveAttribute('aria-modal');
      expect(areaSheet()).toHaveAttribute('inert');

      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => expect(sheet()).toBeNull());
      expect(areaSheet()).toBeInTheDocument();
      expect(areaSheet()).toHaveAttribute('aria-modal', 'true');

      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => expect(areaSheet()).toBeNull());
    });

    it('⚠️ every route out of the Plan tab closes it', async () => {
      await openWall({ mapPane: MAP_PANE });

      fireEvent.click(screen.getByTestId('further-ahead-jump'));

      await waitFor(() => expect(areaSheet()).toBeNull());
      expect(__inspectForTests().layers).toBe(0);
    });

    it('⚠️ the place sheet\'s "Plan from <region>" takes the area sheet under it down too', async () => {
      const ctx = areaCtx();
      await openWall({}, ctx);
      fireEvent.click(screen.getAllByTestId('area-sheet-spot')[0]);
      await screen.findByTestId('location-sheet');
      await settle();

      fireEvent.click(screen.getByTestId('location-sheet-plan'));

      await waitFor(() => expect(areaSheet()).toBeNull());
      expect(sheet()).toBeNull();
      expect(ctx.setOrigin).toHaveBeenCalledWith(REGION);
      expect(document.querySelector('[aria-modal="true"]')).toBeNull();
      // Both dialogs are gone, so focus goes to the first card a frame later. Waited for, or that frame fires in the
      // next test and moves its focus to a card before it opens Find.
      await waitFor(() => expect(document.activeElement).toBe(screen.getAllByTestId('wf-heat-card-button')[0]));
    });

    it('⚠️ the place sheet\'s "Show on map" door takes the area sheet under it down too', async () => {
      const onOpenMapTab = vi.fn();
      await openWall({ mapPane: MAP_PANE, onOpenMapTab });
      fireEvent.click(screen.getAllByTestId('area-sheet-spot')[0]);
      await screen.findByTestId('location-sheet');
      await settle();

      fireEvent.click(screen.getByTestId('location-sheet-map'));

      expect(onOpenMapTab).toHaveBeenCalled();
      await waitFor(() => expect(areaSheet()).toBeNull());
      expect(sheet()).toBeNull();
    });

    it('refuses Find (and ⌘K) while it is up: no third layer', async () => {
      await openWall();

      expectRefused(chord());
      fireEvent.click(findButton());
      await settle();

      expect(find()).toBeNull();
    });

    it('the foot hands the area to the Map as a named-spot lens, on its best window', async () => {
      const onOpenMapTab = vi.fn();
      await openWall({ mapPane: MAP_PANE, onOpenMapTab });

      fireEvent.click(screen.getByTestId('area-sheet-map'));

      expect(onOpenMapTab).toHaveBeenCalledWith(expect.objectContaining({
        date: TODAY, targetType: 'SUNSET', region: null, locationName: null,
        focusNames: ['Whitby', 'Saltburn'],
      }));
      expect(areaSheet()).toBeNull();
    });

    it('with no map door the foot says so rather than offering a dead control', async () => {
      await openWall();

      expect(screen.queryByTestId('area-sheet-map')).toBeNull();
      expect(screen.getByTestId('area-sheet-nomap')).toBeInTheDocument();
    });

    it('⚠️ a Lite reader\'s places outside their picks are listed as outside them, never as unrated', async () => {
      await openWall({}, areaCtx({ allowedLocationIds: [WHITBY], isPro: false, isLiteUser: true }));

      const rows = screen.getAllByTestId('area-sheet-spot');
      const saltburn = rows.find((row) => row.textContent.includes('Saltburn'));
      expect(saltburn).toHaveTextContent('Outside your picks');
      expect(saltburn).not.toHaveTextContent('Not rated');
      expect(screen.getByTestId('area-sheet-note')).toHaveTextContent('1 is outside your picks');
      // Gated places sort after the places the reader may see.
      expect(rows[rows.length - 1]).toBe(saltburn);
    });
  });

  describe('one Back per layer over the area sheet (pinned before W11b)', () => {
    const openOver = async (props) => {
      await openWall(props);
      fireEvent.click(screen.getAllByTestId('area-sheet-spot')[1]);
      await settle();
      expect(__inspectForTests()).toMatchObject({ layers: 2, committedDepth: 2 });
      expect(b.index).toBe(2);
    };

    it('the first Back closes the place sheet alone, the second the area sheet', async () => {
      await openOver();
      await screen.findByTestId('location-sheet');

      await back();
      expect(sheet()).toBeNull();
      expect(areaSheet()).toHaveAttribute('aria-modal', 'true');
      expect(b.index).toBe(1);

      await back();
      expect(areaSheet()).toBeNull();
      expect(__inspectForTests().layers).toBe(0);
      expect(b.index).toBe(0);
      expect(b.history.go).not.toHaveBeenCalled();
    });

    it('does the same while the place sheet\'s chunk is still on the way', async () => {
      held.place = true;
      await openOver();
      expect(screen.getByTestId('location-sheet-fallback')).toBeInTheDocument();

      await back();
      expect(screen.queryByTestId('location-sheet-fallback')).toBeNull();
      expect(areaSheet()).toHaveAttribute('aria-modal', 'true');

      await back();
      expect(areaSheet()).toBeNull();
      expect(b.index).toBe(0);
    });

    it('a route off the screen takes both with one go(-2)', async () => {
      await openOver({ mapPane: MAP_PANE });
      await screen.findByTestId('location-sheet');

      fireEvent.click(screen.getByTestId('further-ahead-jump'));
      await settle();

      expect(areaSheet()).toBeNull();
      expect(sheet()).toBeNull();
      expect(b.history.go.mock.calls).toEqual([[-2]]);
      expect(b.index).toBe(0);
    });
  });

  describe('on Coming up', () => {
    it('⚠️ takes the reader to the Plan tab and opens the sheet there, never over the feed', async () => {
      mount({ ctx: areaCtx() });
      await ready();
      fireEvent.click(screen.getByTestId('further-ahead-jump'));
      await act(async () => { await Promise.resolve(); });
      await findArea('hadrian');

      pickWall();

      expect(await screen.findByTestId('area-sheet')).toBeInTheDocument();
      expectScreen();
      expect(find()).toBeNull();
    });
  });

  describe('on the Map', () => {
    it('hands the area to the Map\'s own channel with its member ids, and opens no sheet', async () => {
      const onFindOnMap = vi.fn();
      mount({ ctx: areaCtx(), props: { mapPane: MAP_PANE, onFindOnMap } });
      await ready();
      openMapView();
      await findArea('hadrian');
      expect(screen.getAllByRole('option')[0]).toHaveTextContent('Show');

      pickWall();

      expect(onFindOnMap).toHaveBeenCalledWith({
        kind: 'area', id: 1, name: "Hadrian's Wall", ids: [WHITBY, SALTBURN],
      });
      expect(areaSheet()).toBeNull();
      expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
    });
  });
});

describe('Your places through the shell (find-and-favourites-plan.md F4)', () => {
  const SALTBURN_SPOT = {
    id: SALTBURN, name: 'Saltburn', lat: 54.58, lng: -0.97, regionName: 'North York Moors & Coast',
    rid: 'North York Moors & Coast', skySubject: true, bortleClass: 3, scores: [5],
  };
  const WALL = {
    id: 1, name: "Hadrian's Wall", kind: 'NAMED', aliases: [], regionId: null, regionName: null, locationIds: [WHITBY],
  };
  const favCtx = () => {
    const base = findCtx();
    return {
      ...base,
      heatSpots: [...base.heatSpots, SALTBURN_SPOT],
      scoreRows: [{
        locationId: WHITBY, locationName: 'Whitby', date: TODAY, targetType: 'SUNSET', rating: 4,
      }],
    };
  };
  beforeEach(() => {
    fetchAreaDirectory.mockResolvedValue([WALL]);
    fetchAreaOutlook.mockResolvedValue([{
      areaId: 1,
      windows: [{
        date: TODAY, targetType: 'SUNSET', ratedMembers: 1, totalMembers: 1, gatedMembers: 0, topRating: 4, topLocationId: WHITBY,
      }],
    }]);
  });

  it('shows Your places above This week for a Pro reader, with served figures', async () => {
    favouritesCtx = favouritesValue({
      places: [WHITBY], areas: [1], locationIds: [WHITBY], bookmarkedAreas: [WALL],
    });
    mount({ ctx: favCtx() });
    await ready();

    const section = await screen.findByTestId('your-places');
    expect(section).toHaveTextContent('Your places');
    expect(section.querySelector('[data-testid="bookmark-mark"]')).not.toBeNull();
    // A sibling above the This week section, never inside it: not under the heading's aria-labelledby, and after the lens.
    expect(screen.getByTestId('this-week')).not.toContainElement(section);
    const heading = screen.getByTestId('this-week-heading');
    expect(section.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(section.nextElementSibling).toBe(screen.getByTestId('this-week'));
    // Not among the almanac's entries either.
    expect(screen.getByTestId('further-ahead')).not.toContainElement(section);
    const chips = within(section).getAllByTestId('your-places-chip');
    expect(chips.map((r) => r.dataset.kind)).toEqual(['area', 'place']);
    expect(within(chips[1]).getByTestId('your-places-detail').textContent).toMatch(/4★/);
  });

  /** Presses a Further ahead "See the plan" door with scrollIntoView recorded; returns what it was called on. */
  const pressPlanDoor = async (favourites) => {
    const { getAlmanac } = await import('../api/almanacApi.js');
    getAlmanac.mockResolvedValue({
      builtFor: TODAY, bands: null, counts: null, conditions: [],
      entries: [{
        id: 'meteor:2026-12-01', type: 'meteor', startDate: '2026-12-01', endDate: '2027-02-28', kind: 'ALMANAC',
        family: 'night-sky', title: 'Perseids', superlative: null, metric: null, prose: null, facts: [],
        threshold: null, coincidence: [],
        action: { label: 'See the plan for 1 Dec →', kind: 'plan', date: '2026-12-01' },
      }],
    });
    // jsdom has no scrollIntoView: install one that records the element it was called on.
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function scroll() { scrolled(this); };
    favouritesCtx = favourites;
    mount({ ctx: favCtx() });
    await ready();
    fireEvent.click(await screen.findByTestId('coming-up-row'));
    await act(async () => { fireEvent.click(screen.getByTestId('coming-up-action')); });
    return scrolled;
  };

  it('"back to This week" scrolls Your places into place (and only it), and still focuses the heading', async () => {
    try {
      const scrolled = await pressPlanDoor(favouritesValue({ places: [WHITBY], locationIds: [WHITBY] }));
      expect(scrolled).toHaveBeenCalledTimes(1);
      expect(scrolled).toHaveBeenCalledWith(screen.getByTestId('your-places'));
      expect(screen.getByTestId('this-week-heading')).toHaveFocus();
    } finally {
      delete Element.prototype.scrollIntoView;
    }
  });

  it('"back to This week" with nothing bookmarked and no hint scrolls the This week section, as before', async () => {
    try {
      const scrolled = await pressPlanDoor(favouritesValue({}));
      expect(screen.queryByTestId('your-places')).toBeNull();
      expect(screen.queryByTestId('your-places-hint')).toBeNull();
      expect(scrolled).toHaveBeenCalledTimes(1);
      expect(scrolled).toHaveBeenCalledWith(screen.getByTestId('this-week'));
      expect(screen.getByTestId('this-week-heading')).toHaveFocus();
    } finally {
      delete Element.prototype.scrollIntoView;
    }
  });

  it('a place with a window opens the map view on it, focused on the place', async () => {
    const onOpenMapTab = vi.fn();
    favouritesCtx = favouritesValue({ places: [WHITBY], locationIds: [WHITBY] });
    mount({ ctx: favCtx(), props: { mapPane: MAP_PANE, onOpenMapTab } });
    await ready();

    fireEvent.click(await screen.findByTestId('your-places-chip'));

    expect(onOpenMapTab).toHaveBeenCalledTimes(1);
    expect(onOpenMapTab.mock.calls[0][0]).toMatchObject({ date: TODAY, inPlace: false });
    expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
  });

  it('an area chip with a window opens the map view on it too, with its spots as the lens', async () => {
    const onOpenMapTab = vi.fn();
    favouritesCtx = favouritesValue({ areas: [1], locationIds: [WHITBY], bookmarkedAreas: [WALL] });
    mount({ ctx: favCtx(), props: { mapPane: MAP_PANE, onOpenMapTab } });
    await ready();

    fireEvent.click(await screen.findByTestId('your-places-chip'));

    expect(onOpenMapTab).toHaveBeenCalledTimes(1);
    expect(onOpenMapTab.mock.calls[0][0]).toMatchObject({ date: TODAY, focusNames: ['Whitby'] });
  });

  it('a chip with no window worth a trip opens the place\'s sheet on the screen', async () => {
    favouritesCtx = favouritesValue({ places: [SALTBURN], locationIds: [SALTBURN] });
    mount({ ctx: favCtx() });
    await ready();

    fireEvent.click(await screen.findByTestId('your-places-chip'));

    expect(await screen.findByTestId('location-sheet')).toBeInTheDocument();
    expectScreen();
  });

  it('an area chip with no window opens the area sheet', async () => {
    fetchAreaOutlook.mockResolvedValue([{
      areaId: 1,
      windows: [{
        date: TODAY, targetType: 'SUNSET', ratedMembers: 0, totalMembers: 1, gatedMembers: 0, topRating: null, topLocationId: null,
      }],
    }]);
    favouritesCtx = favouritesValue({ areas: [1], locationIds: [WHITBY], bookmarkedAreas: [WALL] });
    mount({ ctx: favCtx() });
    await ready();

    fireEvent.click(await screen.findByTestId('your-places-chip'));

    expect(await screen.findByTestId('area-sheet')).toBeInTheDocument();
  });

  it('a Lite reader sees no Your places row (the hint is not due) and no Find group, and Find still opens', async () => {
    favouritesCtx = favouritesValue({ status: 'locked', places: [WHITBY] });
    mount({ ctx: favCtx() });
    await ready();
    expect(screen.queryByTestId('your-places')).toBeNull();
    expect(screen.queryByTestId('your-places-hint')).toBeNull();
    fireEvent.click(findButton());
    await screen.findByTestId('plan-search-panel');
    expect(screen.queryByRole('group', { name: 'Your places' })).toBeNull();
  });

  it('a Pro reader\'s Find rests on Your places, and a pick opens the place as any row does', async () => {
    favouritesCtx = favouritesValue({ places: [WHITBY], locationIds: [WHITBY] });
    mount({ ctx: favCtx() });
    await ready();
    fireEvent.click(findButton());
    const group = await screen.findByRole('group', { name: 'Your places' });
    fireEvent.click(within(group).getByRole('option', { name: /Whitby/ }));
    expect(await screen.findByTestId('location-sheet')).toBeInTheDocument();
    expect(screen.getByTestId('location-sheet-favourite')).toHaveAttribute('data-starred', 'true');
  });

  it('no provider: the screen has no Your places row and no hint', async () => {
    mount({ ctx: favCtx() });
    await ready();
    expect(screen.queryByTestId('your-places')).toBeNull();
    expect(screen.queryByTestId('your-places-hint')).toBeNull();
  });
});

describe('Find rates a place while it is the only thing open (location-sheet indexes, W5)', () => {
  it('a location row prints the place\'s own rating with no sheet, area sheet or watchlist open', async () => {
    const ctx = {
      ...findCtx(),
      scoreRows: [{
        locationId: WHITBY, locationName: 'Whitby', date: TODAY, targetType: 'SUNSET', rating: 4,
      }],
    };
    mount({ ctx });
    await ready();
    fireEvent.click(findButton());
    await type('whitby');
    const row = screen.getByRole('option', { name: /Whitby/ });
    expect(row).toHaveTextContent('4★Tonight Sunset');
  });
});

describe('Find on the map view: its windows and its focus (pinned before W11a)', () => {
  const onTheMap = async (props = {}) => {
    const ctx = findCtx();
    const view = mount({ ctx, props: { mapPane: MAP_PANE, onFindOnMap: vi.fn(), ...props } });
    await ready();
    openMapView();
    await settle();
    return { ...view, ctx };
  };
  const tonight = () => screen.queryAllByRole('option', { name: /Tonight/ });

  it('offers a window as soon as the map\'s dates reach it', async () => {
    const { rerenderShell } = await onTheMap({ forecastDates: ['2026-12-25'] });
    fireEvent.click(findButton());
    await screen.findByTestId('plan-search-panel');
    expect(tonight()).toHaveLength(0);

    rerenderShell({ forecastDates: [TODAY] });

    expect(tonight().length).toBeGreaterThan(0);
  });

  it('drops a window as soon as a refresh takes its card away', async () => {
    const { rerenderShell, ctx } = await onTheMap({ forecastDates: [TODAY] });
    fireEvent.click(findButton());
    await screen.findByTestId('plan-search-panel');
    expect(tonight().length).toBeGreaterThan(0);

    briefingContext.useWindowFirstBriefing.mockReturnValue(shellCtx({ ...ctx, heatStripCards: [] }));
    rerenderShell({});

    expect(tonight()).toHaveLength(0);
  });

  it('⚠️ a ⌘K open over the map returns focus to the view\'s own Find button, without scrolling', async () => {
    await onTheMap();
    act(() => { document.activeElement.blur(); });
    await expectActs();
    const button = screen.getByTestId('map-screen-find');
    const focus = vi.spyOn(button, 'focus');

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(find()).toBeNull());
    expect(document.activeElement).toBe(button);
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });
});

describe('a place picked while its sheet is still on the way (pinned before W11a)', () => {
  it('leaves focus alone: the sheet on the way is not handed back to the Find button', async () => {
    held.place = true;
    mount();
    await ready();
    await expectActs();
    await type('whitby');
    const focus = vi.spyOn(findButton(), 'focus');

    fireEvent.click(screen.getByRole('option', { name: /Whitby/ }));
    await settle();

    expect(screen.getByTestId('location-sheet-fallback')).toBeInTheDocument();
    expect(focus).not.toHaveBeenCalled();
  });
});
