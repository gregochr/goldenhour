import React, { useEffect } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import { AskProvider } from '../context/AskContext.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { useMapScreen } from '../context/MapScreenContext.jsx';
import { installViewport, resetViewport } from './askViewport.js';
import { matrixCtx, shellCtx, TODAY } from './askShellHarness.jsx';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { registerMapDoor } from './shellMapDoor.js';

/**
 * `openMap`'s request shapes, through the real shell: the door each request becomes, the address the view is seeded
 * with and the note. Written against `main` before `openMapBody` became pure helpers (`utils/mapOpenRequest.js`,
 * `docs/engineering/shell-app-split-plan.md` W1), and unchanged by that step.
 *
 * <p>The pane is a stub that publishes no route of its own, so the address the test reads is the one the request
 * seeded, not one the pane overwrote.
 */
vi.mock('../api/askApi.js', async (original) => {
  const real = await original();
  return {
    ...real, getReady: vi.fn(), ask: vi.fn(), getAskSettings: vi.fn(),
  };
});
import { getAskSettings, getReady } from '../api/askApi.js';
import { readyResponse, settings } from './askFixtures.js';
vi.mock('../api/almanacApi.js', () => ({
  ALMANAC_DAYS: 90,
  getAlmanac: vi.fn().mockResolvedValue({
    builtFor: '2026-10-05', bands: null, counts: null, conditions: [], entries: [],
  }),
}));
vi.mock('../api/areasApi.js', () => ({ fetchAreaDirectory: vi.fn(), fetchAreaOutlook: vi.fn() }));
import { fetchAreaDirectory, fetchAreaOutlook } from '../api/areasApi.js';

vi.setConfig({ testTimeout: 30000 });

const WHITBY = { id: 11, name: 'Whitby' };
const SALTBURN = { id: 12, name: 'Saltburn' };
const win = { date: TODAY, eventType: 'SUNSET' };

let browser;
let doors;

function StubPane() {
  const mapScreen = useMapScreen();
  useEffect(() => {
    mapScreen?.publishHeader({
      title: 'Tonight Sunset', verdictLabel: 'Worth it', best: null, confidence: 'HIGH', light: null,
    });
  }, [mapScreen]);
  return <div className="wf-map-tab" data-testid="map-pane-stub" tabIndex={-1} />;
}

function mount(props = {}) {
  installViewport(1280);
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(shellCtx(matrixCtx()));
  const onOpenMapTab = vi.fn();
  const register = vi.fn((next) => { doors = next; registerMapDoor(next); });
  render(
    <AskProvider>
      <WindowFirstShell
        onOpenSettings={vi.fn()}
        onSignOut={vi.fn()}
        locations={[WHITBY, SALTBURN]}
        mapPane={<StubPane />}
        onOpenMapTab={onOpenMapTab}
        onFindOnMap={vi.fn()}
        forecastDates={[TODAY]}
        registerOpenMap={register}
        {...props}
      />
    </AskProvider>,
  );
  return { onOpenMapTab };
}

/** Opens the view with this request, then makes the first gesture so the layer writes its address. */
async function open(request) {
  await act(async () => { doors.open(request); });
  await act(async () => { fireEvent.click(document.body); });
  await browser.settle();
}

const hash = () => browser.win.location.hash;
const view = () => screen.queryByRole('region', { name: 'Tonight Sunset' });
const viewIsOpen = () => view() !== null;
const sent = (onOpenMapTab) => onOpenMapTab.mock.calls.at(-1)[0];

/**
 * What a door carries on top of its identity: the outlier keys and the in-place flag, then the Plan's lenses read
 * live (this harness has no rating floor and a 45-minute reach tier).
 */
const rest = (inPlace = false) => ({
  outlierKeys: expect.any(Set), inPlace, minRating: null, limitMinutes: 45,
});
/** The keys a door carries after its own, in order: what `decorateDoor` and `openMapDoor` add. */
const TAIL = ['outlierKeys', 'inPlace', 'minRating', 'limitMinutes'];

beforeEach(() => {
  getReady.mockResolvedValue(readyResponse());
  getAskSettings.mockResolvedValue(settings());
  fetchAreaDirectory.mockResolvedValue([]);
  fetchAreaOutlook.mockResolvedValue({ outlook: [] });
  browser = installBackBrowser();
  doors = null;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetViewport();
  uninstallBackBrowser();
  document.documentElement.style.overflow = '';
});

/**
 * Asserts a sent door whole: its own fields, then the keys `decorateDoor` and `openMapDoor` add, in that order. `toEqual`
 * ignores keys whose value is `undefined` and their order, so the keys are pinned on their own.
 */
function expectDoor(door, identity, inPlace = false) {
  expect(door).toEqual({ ...identity, ...rest(inPlace) });
  expect(Object.keys(door)).toEqual([...Object.keys(identity), ...TAIL]);
}

describe('the door a request becomes', () => {
  it('a warning focus is the warning door, with its region when it names one', async () => {
    const { onOpenMapTab } = mount();
    await open({ window: win, focus: { kind: 'warning', warningId: 'w-1', regionId: 7 } });
    expectDoor(sent(onOpenMapTab), {
      kind: 'warning', date: TODAY, eventType: 'SUNSET', warningId: 'w-1', regionId: 7,
    });
  });

  it('a warning focus with no region carries a null region, not an absent one', async () => {
    const { onOpenMapTab } = mount();
    await open({ window: win, focus: { kind: 'warning', warningId: 'w-1' } });
    expectDoor(sent(onOpenMapTab), {
      kind: 'warning', date: TODAY, eventType: 'SUNSET', warningId: 'w-1', regionId: null,
    });
  });

  it('an astro focus is the astro door for the window\'s date', async () => {
    const { onOpenMapTab } = mount();
    await open({ window: { date: TODAY, eventType: 'ASTRO' }, focus: { kind: 'astro' } });
    expectDoor(sent(onOpenMapTab), { kind: 'astro', date: TODAY });
  });

  it('an aurora focus is exactly the aurora door', async () => {
    const { onOpenMapTab } = mount();
    await open({ window: { date: TODAY, eventType: 'AURORA' }, focus: { kind: 'aurora' } });
    expectDoor(sent(onOpenMapTab), { kind: 'aurora', date: TODAY });
  });

  it('a names focus is a plain door with no kind, no region and no place', async () => {
    const { onOpenMapTab } = mount();
    await open({ window: win, focus: { kind: 'names', focusNames: ['Whitby', 'Saltburn'] } });
    expectDoor(sent(onOpenMapTab), {
      date: TODAY,
      targetType: 'SUNSET',
      region: null,
      locationName: null,
      focusNames: ['Whitby', 'Saltburn'],
    });
  });

  it('a region focus is the region door named for the focus', async () => {
    const { onOpenMapTab } = mount();
    await open({ window: win, focus: { kind: 'region', name: 'North York Moors & Coast' } });
    expectDoor(sent(onOpenMapTab), {
      kind: 'region',
      region: 'North York Moors & Coast',
      date: TODAY,
      eventType: 'SUNSET',
      locationNames: null,
      label: null,
      filterAction: null,
    });
  });

  it('a place named in the focus is the location door, with no roster lookup needed', async () => {
    const { onOpenMapTab } = mount();
    await open({ window: win, focus: { kind: 'location', name: 'Saltburn' } });
    expectDoor(sent(onOpenMapTab), {
      kind: 'location', locationName: 'Saltburn', date: TODAY, eventType: 'SUNSET',
    });
  });

  it('a place by id with a name of its own uses that name, not the roster\'s', async () => {
    const { onOpenMapTab } = mount();
    await open({ window: win, focus: { kind: 'location', id: 11, name: 'Whitby Abbey' } });
    expectDoor(sent(onOpenMapTab), {
      kind: 'location', locationName: 'Whitby Abbey', date: TODAY, eventType: 'SUNSET',
    });
  });

  it('a place by id the roster does not hold falls back to the event door', async () => {
    const { onOpenMapTab } = mount();
    await open({ window: win, focus: { kind: 'location', id: 999 } });
    expectDoor(sent(onOpenMapTab), { kind: 'event', date: TODAY, eventType: 'SUNSET' });
  });

  it('a place by id with no roster at all falls back to the event door', async () => {
    const { onOpenMapTab } = mount({ locations: null });
    await open({ window: win, focus: { kind: 'location', id: 11 } });
    expectDoor(sent(onOpenMapTab), { kind: 'event', date: TODAY, eventType: 'SUNSET' });
  });

  it('a focus of a kind nobody knows is the event door', async () => {
    const { onOpenMapTab } = mount();
    await open({ window: win, focus: { kind: 'mystery', name: 'Whitby' } });
    expectDoor(sent(onOpenMapTab), { kind: 'event', date: TODAY, eventType: 'SUNSET' });
  });

  it('a normalised trigger wins over the window and the focus, and is sent whole', async () => {
    const { onOpenMapTab } = mount();
    const trigger = {
      kind: 'location', locationName: 'Saltburn', date: '2026-10-06', eventType: 'SUNRISE',
    };
    await open({ window: win, focus: { kind: 'aurora' }, trigger });
    expectDoor(sent(onOpenMapTab), trigger);
  });

  it('a trigger alone, with no window, is sent whole', async () => {
    const { onOpenMapTab } = mount();
    const trigger = { kind: 'event', date: '2026-10-06', eventType: 'SUNRISE' };
    await open({ trigger });
    expectDoor(sent(onOpenMapTab), trigger);
  });

  it('a window with no date and no trigger makes no door, and the view opens', async () => {
    const { onOpenMapTab } = mount();
    await open({ window: { eventType: 'SUNSET' }, focus: { kind: 'aurora' } });
    expect(onOpenMapTab).not.toHaveBeenCalled();
    expect(viewIsOpen()).toBe(true);
  });

  it('no request at all makes no door either, and the view opens', async () => {
    const { onOpenMapTab } = mount();
    await open();
    expect(onOpenMapTab).not.toHaveBeenCalled();
    expect(viewIsOpen()).toBe(true);
  });
});

describe('the camera frame', () => {
  it('a frame rides on the door when the request names one', async () => {
    const { onOpenMapTab } = mount();
    await open({ window: win, frame: 'home-and-place' });
    expect(sent(onOpenMapTab).frame).toBe('home-and-place');
  });

  it('a request without a frame sends a door with no frame key at all', async () => {
    const { onOpenMapTab } = mount();
    await open({ window: win });
    expect(sent(onOpenMapTab)).not.toHaveProperty('frame');
  });

  it('a frame rides on a trigger door too', async () => {
    const { onOpenMapTab } = mount();
    await open({
      trigger: { kind: 'event', date: TODAY, eventType: 'SUNSET' }, frame: 'home-and-place',
    });
    expect(sent(onOpenMapTab).frame).toBe('home-and-place');
  });
});

describe('the address the view is seeded with', () => {
  it('a place by id is addressed by that id', async () => {
    mount();
    await open({ window: win, focus: { kind: 'location', id: 12, name: 'Saltburn' } });
    expect(hash()).toBe(`#map/${TODAY}/sunset/12`);
  });

  it('a place by id keeps its id even when the roster does not hold it', async () => {
    mount();
    await open({ window: win, focus: { kind: 'location', id: 99, name: 'Elsewhere' } });
    expect(hash()).toBe(`#map/${TODAY}/sunset/99`);
  });

  it('a place by name only is found in the roster by that name', async () => {
    mount();
    await open({ window: win, focus: { kind: 'location', name: 'Saltburn' } });
    expect(hash()).toBe(`#map/${TODAY}/sunset/12`);
  });

  it('a place by name the roster does not hold is addressed with no place', async () => {
    mount();
    await open({ window: win, focus: { kind: 'location', name: 'Nowhere' } });
    expect(hash()).toBe(`#map/${TODAY}/sunset`);
  });

  it('a trigger door about a place addresses that place', async () => {
    mount();
    await open({
      trigger: {
        kind: 'location', locationName: 'Whitby', date: '2026-10-06', eventType: 'SUNRISE',
      },
    });
    expect(hash()).toBe('#map/2026-10-06/sunrise/11');
  });

  it('a trigger door about no place is addressed with no place, in the door\'s own event', async () => {
    mount();
    await open({ trigger: { kind: 'event', date: '2026-10-06', eventType: 'SUNRISE' } });
    expect(hash()).toBe('#map/2026-10-06/sunrise');
  });

  it('a trigger door that names its window as targetType is addressed by that', async () => {
    mount();
    await open({ trigger: { date: '2026-10-06', targetType: 'SUNSET', region: null } });
    expect(hash()).toBe('#map/2026-10-06/sunset');
  });

  it('the window\'s own event wins over a night door\'s event', async () => {
    mount();
    await open({ window: { date: TODAY, eventType: 'SUNRISE' }, focus: { kind: 'aurora' } });
    expect(hash()).toBe(`#map/${TODAY}/sunrise`);
  });

  it('an aurora door with no event on its window is addressed as the aurora', async () => {
    mount();
    await open({ window: { date: TODAY }, focus: { kind: 'aurora' } });
    expect(hash()).toBe(`#map/${TODAY}/aurora`);
  });

  it('an astro door with no event on its window is addressed as the night', async () => {
    mount();
    await open({ window: { date: TODAY }, focus: { kind: 'astro' } });
    expect(hash()).toBe(`#map/${TODAY}/night`);
  });

  it('a request with no date seeds only the bare address', async () => {
    mount();
    await open({ window: { eventType: 'SUNSET' } });
    expect(hash()).toBe('#map');
  });

  it('a view already open is moved in place: the address is not re-seeded', async () => {
    const { onOpenMapTab } = mount();
    await open({ window: win, focus: { kind: 'location', id: 12, name: 'Saltburn' } });
    await open({ window: { date: '2026-10-06', eventType: 'SUNRISE' }, focus: { kind: 'location', id: 11 } });
    expectDoor(sent(onOpenMapTab), {
      kind: 'location', locationName: 'Whitby', date: '2026-10-06', eventType: 'SUNRISE',
    }, true);
    expect(hash()).toBe(`#map/${TODAY}/sunset/12`);
  });
});

describe('the note', () => {
  it('a note on the request is shown under the header', async () => {
    mount();
    await open({ window: win, note: 'That sunrise has passed' });
    expect(screen.getByTestId('screen-note')).toHaveTextContent(/^That sunrise has passed$/);
  });

  it('with no note nothing is shown', async () => {
    mount();
    await open({ window: win });
    expect(screen.queryByTestId('screen-note')).toBeNull();
  });
});

describe('the defaults', () => {
  it('a null for every field, loadTime included, behaves as the default', async () => {
    const { onOpenMapTab } = mount();
    await open({
      window: null, focus: null, from: null, trigger: null, loadTime: null, note: null, frame: null,
    });
    expect(onOpenMapTab).not.toHaveBeenCalled();
    expect(viewIsOpen()).toBe(true);
    expect(screen.queryByTestId('screen-note')).toBeNull();
  });
});

describe('the view the request opens', () => {
  it('a load-time open is activation-gated: no history entry until the first gesture', async () => {
    mount();
    await act(async () => { doors.open({ window: win, loadTime: true }); });
    await browser.settle();
    expect(browser.history.pushState).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(document.body); });
    await browser.settle();
    expect(browser.history.pushState).toHaveBeenCalledTimes(1);
  });

  it('a press is not load-time: the entry is pushed on the open itself', async () => {
    mount();
    await act(async () => { doors.open({ window: win }); });
    await browser.settle();
    expect(browser.history.pushState).toHaveBeenCalledTimes(1);
  });

  it('closing returns focus to the element the request named', async () => {
    mount();
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    await act(async () => { doors.open({ window: win, from: opener }); });
    await act(async () => { doors.close(); });
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
