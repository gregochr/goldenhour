import './mapViewQuietMocks.jsx';
import { Suspense, lazy } from 'react';
import { AskApiError } from '../api/askApi.js';
import { SETTLE_REFIT_MS } from '../components/map/AskCameraController.jsx';
import { useMapHandoffs } from '../hooks/useMapHandoffs.js';
import { closeMapView, openMapView, registerMapDoor } from './shellMapDoor.js';
import { installViewport, resetViewport } from './askViewport.js';
/**
 * The phone Map's "Show on map" as ONE chain (F5, `docs/engineering/ask-photocast-plan.md` §2.8, and F4's
 * "For F5 (5)"; one-place-card-plan.md §6): the real `WindowFirstShell` hosting the real Map pane and peek sheet, with
 * a host that hands doors to the pane as `App` does. The pieces are each tested alone (`AskPeekChain` the peek's half);
 * this proves they meet: the window moves to the pick's, the place's card opens, the view stays, and the conversation
 * survives. Also the order of an Ask choice against a door onto the map. Only Leaflet, the heat canvas and the network
 * are replaced.
 */
import React, { useEffect, useState } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, waitFor,
} from '@testing-library/react';

vi.mock('leaflet', () => {
  const icon = () => ({});
  const divIcon = (options) => ({ options });
  const point = (x, y) => ({ x, y });
  const STOPPED_EVENTS = ['mousedown', 'touchstart', 'dblclick', 'contextmenu'];
  const DomEvent = {
    disableClickPropagation: (el) => {
      for (const type of STOPPED_EVENTS) el.addEventListener(type, (e) => e.stopPropagation());
      el._leaflet_disable_click = true;
    },
    disableScrollPropagation: () => {},
  };
  const DomUtil = { setPosition: () => {} };
  const latLngBounds = (points) => ({ points });
  const L = {
    icon, divIcon, point, DomEvent, DomUtil, latLngBounds,
  };
  return { default: L, ...L };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));

let fakeMap;

function makeMap() {
  const handlers = new Map();
  const container = document.createElement('div');
  document.body.appendChild(container);
  Object.defineProperty(container, 'offsetWidth', { value: 800, configurable: true });
  const panes = {};
  return {
    flyToBoundsCalls: [],
    flyToCalls: [],
    zoom: 9,
    container,
    getZoom() { return this.zoom; },
    getSize: () => ({ x: 800, y: 500 }),
    getContainer: () => container,
    getCenter: () => ({ lat: 55, lng: -2 }),
    getBounds: () => ({ contains: () => true }),
    latLngToContainerPoint: ([lat, lng]) => ({ x: (lng + 3) * 100, y: (56 - lat) * 100 }),
    containerPointToLayerPoint: (p) => ({ x: -40 + p[0], y: -25 + p[1] }),
    project: ([lat, lng]) => ({ add: ([dx, dy]) => ({ lat: lat + dy, lng: lng + dx }) }),
    unproject: (p) => p,
    createPane: (name) => {
      const el = document.createElement('div');
      panes[name] = el;
      container.appendChild(el);
      return el;
    },
    getPane: (name) => panes[name] || null,
    on(events, fn) { for (const e of events.split(' ')) handlers.set(e, [...(handlers.get(e) || []), fn]); },
    off(events, fn) {
      for (const e of events.split(' ')) handlers.set(e, (handlers.get(e) || []).filter((h) => h !== fn));
    },
    once: () => {},
    eachLayer: () => {},
    fitBounds: () => {},
    setView: () => {},
    invalidateSize: () => {},
    panInside: () => {},
    flyToBounds(bounds, options) { this.flyToBoundsCalls.push([bounds, options]); },
    flyTo(latlng, zoom) { this.flyToCalls.push([latlng, zoom]); },
  };
}

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div>{children}</div>,
  TileLayer: () => null,
  Popup: ({ children }) => <div>{children}</div>,
  Polyline: () => null,
  useMapEvents: (handlers) => {
    React.useEffect(() => {
      const target = fakeMap.container;
      const entries = Object.entries(handlers || {}).map(([eventName, handler]) => {
        if (eventName !== 'click') return [eventName, handler];
        const gated = (e) => {
          let el = e.target;
          while (el && el !== target) {
            if (el._leaflet_disable_click) return;
            el = el.parentNode;
          }
          handler(e);
        };
        return [eventName, gated];
      });
      for (const [eventName, handler] of entries) target.addEventListener(eventName, handler);
      return () => {
        for (const [eventName, handler] of entries) target.removeEventListener(eventName, handler);
      };
    });
    return fakeMap;
  },
  useMap: () => fakeMap,
}));

vi.mock('../components/MapHeatLayer.jsx', () => ({
  default: ({ dim }) => <div data-testid="map-heat-layer" data-dim={dim} />,
}));
/** Set by the tablet block below: its Ask sheet must be the real, modal one, which is what holds the camera. */
let mockRealSheet = false;
vi.mock('../components/BottomSheet.jsx', async (importOriginal) => {
  const { default: Sheet } = await importOriginal();
  return { default: (props) => (mockRealSheet ? <Sheet {...props} /> : <div>{props.children}</div>) };
});
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
let mockIsMobile = true;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));
vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getReady: vi.fn(),
  ask: vi.fn(),
  getAskSettings: vi.fn(),
}));
import { ask, getAskSettings, getReady } from '../api/askApi.js';

let briefingValue = null;
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({
  useWindowFirstBriefing: () => briefingValue,
}));

import WindowFirstMapPane from '../components/WindowFirstMapPane.jsx';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import { shellCtx } from './askShellHarness.jsx';
import {
  briefing, NOW, ownResponse, pick, readyResponse, SALTBURN, settings, WHITBY,
} from './askFixtures.js';

import { AskProvider } from '../context/AskContext.jsx';
import { CaptureAsk as Capture, latestAsk as ask$ } from './askProbe.jsx';

const TODAY = '2026-10-05';
const TOMORROW = '2026-10-06';
const REGION = 'North York Moors & Coast';

const loc = (id, name, lat, lon, forecasts) => ({
  id, name, lat, lon, regionName: REGION, bortleClass: 4, locationType: ['SEASCAPE'],
  forecastsByDate: new Map(Object.entries(forecasts)),
});
const sun = (date, kind, rating) => ({
  [kind]: {
    rating,
    solarEventTime: `${date}T${kind === 'sunset' ? '17:41' : '05:58'}:00`,
    fierySkyPotential: 70,
    goldenHourPotential: 60,
  },
});
const LOCATIONS = [
  loc(WHITBY, 'Whitby', 54.49, -0.61, {
    [TODAY]: sun(TODAY, 'sunset', 5), [TOMORROW]: sun(TOMORROW, 'sunrise', 4),
  }),
  loc(SALTBURN, 'Saltburn', 54.58, -0.97, { [TODAY]: sun(TODAY, 'sunset', 4) }),
];
const HEAT_SPOTS = LOCATIONS.map((l) => ({
  id: l.id, name: l.name, lat: l.lat, lng: l.lon, regionName: l.regionName, rid: l.regionName, bortleClass: 4, scores: [5],
}));
const card = (date, targetType, over = {}) => ({
  key: `${date}:${targetType}`,
  date,
  targetType,
  dow: date === TODAY ? 'Mon' : 'Tue',
  sunrise: targetType === 'SUNRISE',
  label: date === TODAY ? 'Tonight sunset' : 'Tomorrow sunrise',
  time: targetType === 'SUNSET' ? '18:41' : '06:58',
  verdict: 'WORTH_IT',
  verdictLabel: 'Worth it',
  bestRating: 5,
  confidence: 'high',
  away: false,
  pool: [],
  badges: [],
  ...over,
});
const CARDS = [card(TODAY, 'SUNSET'), card(TOMORROW, 'SUNRISE')];

/** The shell's own context fields, with the Map pane's on top. */
function context() {
  return {
    ...shellCtx(),
    heatSpots: HEAT_SPOTS,
    heatPointSets: new Map([[`${TODAY}:SUNSET`, []], [`${TOMORROW}:SUNRISE`, []]]),
    heatStripCards: CARDS,
    reachById: new Map([[WHITBY, { driveMinutes: 95, distanceMiles: 60 }]]),
    effectiveReachById: new Map(),
    scoreRows: [],
    scoresLoaded: true,
    briefing: { ...briefing(), hotTopics: [] },
    regions: [{ id: 5, name: REGION, enabled: true }],
    todayStr: TODAY,
    origin: null,
  };
}

let pressDoor;
let setPaneThere;
/** What `App` does: its own hook hands the pane each door the shell's "Show on map" (or a test's press) makes. */
function Host({ onOpenSettings }) {
  const [date, setDate] = useState(TODAY);
  const { openMapTabFromPlan, mapTabHandoff } = useMapHandoffs({
    rewind: null, selectDate: setDate, visibleLocations: LOCATIONS, briefingScores: new Map(), todayStr: TODAY, tomorrowStr: TOMORROW,
  });
  const [door, setDoor] = useState(null);
  const [paneThere, setPane] = useState(true);
  useEffect(() => {
    pressDoor = setDoor;
    setPaneThere = setPane;
  }, []);
  const handoff = door ?? mapTabHandoff;
  return (
    <AskProvider>
      <Capture />
      <WindowFirstShell registerOpenMap={registerMapDoor}
        onOpenSettings={onOpenSettings}
        onSignOut={vi.fn()}
        onShowOnMap={vi.fn()}
        locations={LOCATIONS}
        mapHandoff={handoff}
        onOpenMapTab={openMapTabFromPlan}
        mapPane={paneThere ? (
          <WindowFirstMapPane
            handoff={handoff}
            locations={LOCATIONS}
            dates={[TODAY, TOMORROW]}
            selectedDate={date}
            onSelectDate={setDate}
            autoEventType="SUNSET"
          />
        ) : null}
      />
    </AskProvider>
  );
}

function withMeasuredLayout(width, height) {
  const w = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  const h = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => width });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => height });
  return () => {
    if (w) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', w);
    else delete HTMLElement.prototype.offsetWidth;
    if (h) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', h);
    else delete HTMLElement.prototype.offsetHeight;
  };
}

let restoreLayout;
let observers;
let originalRO;
beforeEach(() => {
  mockIsMobile = true;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  restoreLayout = withMeasuredLayout(90, 22);
  localStorage.clear();
  observers = [];
  originalRO = global.ResizeObserver;
  global.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }

    observe() {}

    unobserve() {}

    disconnect() {}
  };
  getReady.mockResolvedValue(readyResponse());
  getAskSettings.mockResolvedValue(settings());
  briefingValue = context();
  fakeMap = makeMap();
});

afterEach(() => {
  restoreLayout();
  global.ResizeObserver = originalRO;
  briefingValue = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  fakeMap?.container.remove();
});

const sheet = () => screen.getByTestId('wf-map-peek');
const mode = () => sheet().getAttribute('data-ask');
/** The shell hiding (0 x 0) or showing the Map's panel: the pane's own ResizeObserver fires with its box. */
const paneBox = async (width, height) => {
  const pane = screen.getByTestId('window-first-map-pane');
  vi.spyOn(pane, 'getBoundingClientRect').mockReturnValue({
    width, height, top: 0, left: 0, right: width, bottom: height,
  });
  await act(async () => { observers.forEach((o) => o.callback([])); });
};
/** On the Map tab with an answer in the open Ask section, pick 2 (Whitby, TOMORROW's sunrise) planned. */
async function planOnTheMap(onOpenSettings = vi.fn()) {
  render(<Host onOpenSettings={onOpenSettings} />);
  await waitFor(() => expect(ask$?.availability).toBe('on'));
  openMapView();
  await screen.findByTestId('wf-map-peek');
  await act(async () => { fireEvent.click(screen.getByTestId('wf-map-peek-btn-ask')); });
  ask.mockResolvedValue(ownResponse({
    picks: [
      pick({
        rank: 1, locationId: SALTBURN, locationName: 'Saltburn', why: 'Close, and the sky is open.',
      }),
      pick({
        rank: 2, date: TOMORROW, targetType: 'SUNRISE', windowId: `${TOMORROW}_sunrise`,
      }),
    ],
    events: [],
  }));
  await act(async () => { fireEvent.change(screen.getByTestId('ask-input'), { target: { value: 'Where?' } }); });
  await act(async () => { fireEvent.submit(screen.getByTestId('ask-input-row')); });
  await screen.findByTestId('ask-picks');
  await act(async () => { fireEvent.click(screen.getByTestId('ask-plan-this-2')); });
}

describe('Show on map, from the phone Map’s Ask section, through the real shell', () => {
  it('goes to the PICK’s window with its place card, the view stays, and the conversation stays', async () => {
    await planOnTheMap();
    expect(ask$.phase).toBe('plan');
    expect(mode()).toBe('expanded');

    await act(async () => { fireEvent.click(screen.getByTestId('ask-plan-open')); });

    expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
    expect(screen.getByTestId('map-screen-title')).toHaveTextContent(/sunrise/i);
    expect(await screen.findByTestId('map-callout')).toHaveTextContent('Whitby');
    expect(document.querySelectorAll('[aria-modal="true"]')).toHaveLength(0);
    // The press is what a tap on the pick's marker is: the pick is chosen, and the answer is kept.
    expect(ask$.selectedPick).toBe(2);
    expect(ask$.pickCards).toHaveLength(2);
  });
});

describe('an Ask choice and a door onto the map, in press order, through the real shell and pane', () => {
  const DOOR_TODAY = {
    source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, minRating: null, limitMinutes: null,
    locationName: null, nonce: 1,
  };
  const title = () => screen.getByTestId('map-screen-title');

  async function signedIn() {
    render(<Host onOpenSettings={vi.fn()} />);
    await waitFor(() => expect(ask$?.availability).toBe('on'));
  }

  /** Plans a Ready answer's pick, which is tomorrow's sunrise. */
  async function planSunrise() {
    const ready = readyResponse().questions[0];
    ready.answer.picks = [pick({ date: TOMORROW, targetType: 'SUNRISE', windowId: `${TOMORROW}_sunrise` })];
    act(() => ask$.openReady(ready));
    await waitFor(() => expect(ask$.pickCards).toHaveLength(1));
    act(() => ask$.openPlan(1));
  }

  /** What `App` does for a card press: the handoff and the view's opening, in one batch. */
  async function pressCardAndOpen() {
    act(() => {
      pressDoor(DOOR_TODAY);
      openMapView();
    });
    await screen.findByTestId('window-first-map-pane');
  }

  async function openAfterwards() {
    act(() => openMapView());
    await screen.findByTestId('window-first-map-pane');
  }

  it('choice, then door: the door’s window', async () => {
    await signedIn();
    await planSunrise();

    await pressCardAndOpen();

    expect(title()).toHaveTextContent(/sunset/i);
    expect(title()).not.toHaveTextContent(/sunrise/i);
  });

  it('door, then choice, then the pane’s first mount: the choice’s window', async () => {
    await signedIn();
    act(() => pressDoor(DOOR_TODAY));
    await planSunrise();

    await openAfterwards();

    expect(title()).toHaveTextContent(/sunrise/i);
  });

  it('the pane withdrawn and returned, then a new choice: the choice’s window', async () => {
    await signedIn();
    await pressCardAndOpen();
    fireEvent.click(screen.getByTestId('map-screen-close'));
    act(() => setPaneThere(false));
    await planSunrise();
    act(() => setPaneThere(true));

    await openAfterwards();

    expect(title()).toHaveTextContent(/sunrise/i);
  });
});

/**
 * The reader's latest press decides: an Ask choice made while the map was closed must not fire over the door that
 * opens it afterwards. The host hands the pane each door the way `App` does (`planMapHandoff`, a new nonce).
 */
function DoorHost({ Pane = WindowFirstMapPane }) {
  const [date, setDate] = useState(TODAY);
  // `App`'s own hook, so each door is handed to the pane exactly as the app hands it.
  const { openMapTabFromPlan, mapTabHandoff } = useMapHandoffs({
    rewind: null, selectDate: setDate, visibleLocations: LOCATIONS, briefingScores: new Map(), todayStr: TODAY, tomorrowStr: TOMORROW,
  });
  return (
    <AskProvider>
      <Capture />
      <WindowFirstShell registerOpenMap={registerMapDoor}
        onOpenSettings={vi.fn()}
        onSignOut={vi.fn()}
        onShowOnMap={vi.fn()}
        mapHandoff={mapTabHandoff}
        onOpenMapTab={openMapTabFromPlan}
        locations={[]}
        mapPane={(
          <Suspense fallback={null}>
            <Pane
              locations={LOCATIONS}
              dates={[TODAY, TOMORROW]}
              selectedDate={date}
              onSelectDate={setDate}
              autoEventType="SUNSET"
              handoff={mapTabHandoff}
            />
          </Suspense>
        )}
      />
    </AskProvider>
  );
}

/* The dock at desktop width, for the door suite below. */
const TONIGHT = { window: { date: TODAY, eventType: 'SUNSET' } };
const pill = () => screen.getByTestId('wf-win-pill');
const press = (testId) => act(async () => { fireEvent.click(screen.getByTestId(testId)); });
const door = async (request) => {
  openMapView(request);
  await screen.findByTestId('wf-win-pill');
  await act(async () => {});
};
const sendQuestion = async (text) => {
  await act(async () => { fireEvent.change(screen.getByTestId('ask-input'), { target: { value: text } }); });
  await act(async () => { fireEvent.submit(screen.getByTestId('ask-input-row')); });
};
/** Pick 1 is Saltburn tonight; pick 2 is Whitby at tomorrow's sunrise. */
const twoPicks = () => ownResponse({
  picks: [
    pick({ rank: 1, locationId: SALTBURN, locationName: 'Saltburn' }),
    pick({
      rank: 2, date: TOMORROW, targetType: 'SUNRISE', windowId: `${TOMORROW}_sunrise`,
    }),
  ],
  events: [],
});
const moves = () => fakeMap.flyToBoundsCalls.length + fakeMap.flyToCalls.length;
async function dockOpen(Pane) {
  mockIsMobile = false;
  render(<DoorHost Pane={Pane} />);
  await waitFor(() => expect(ask$?.availability).toBe('on'));
  await press('ask-field');
  await screen.findByTestId('ask-dock');
  ask.mockResolvedValue(twoPicks());
}
/** A follow-up is still out when tonight's door is used; answer it with `reply` or `refuse`. */
async function askThenUseADoor() {
  let resolve;
  let reject;
  ask.mockReturnValueOnce(new Promise((res, rej) => { resolve = res; reject = rej; }));
  await sendQuestion('And later?');
  await door(TONIGHT);
  return {
    reply: (data) => act(async () => { resolve(data); }),
    refuse: () => act(async () => { reject(new AskApiError({ status: 429, code: 'RATE_LIMITED', error: 'Slow down.' })); }),
  };
}
/** The dock holds an answer and the map has not been opened. */
async function answerInTheDock(Pane) {
  await dockOpen(Pane);
  await sendQuestion('Where?');
  await screen.findByTestId('ask-picks');
}

describe('Ask PhotoCast and a map door, through the real shell (desktop dock)', () => {
  it('"Show on map" flies the camera to the answer on the first opening', async () => {
    await answerInTheDock();
    await press('ask-show-on-map-2');
    await act(async () => {});
    expect(fakeMap.flyToBoundsCalls).toHaveLength(1);
  });

  it('"Show on map" after an earlier door flies to its pick, without fitting the answer again', async () => {
    await answerInTheDock();
    await door(TONIGHT);
    closeMapView();
    await press('ask-show-on-map-2');
    await act(async () => {});
    expect(fakeMap.flyToCalls).toHaveLength(1);
    expect(fakeMap.flyToBoundsCalls).toHaveLength(0);
  });

  it('an open with no door fits a waiting answer’s picks', async () => {
    await answerInTheDock();
    await door({});
    expect(fakeMap.flyToBoundsCalls).toHaveLength(1);
  });

  it('a waiting answer does not move the camera over a door', async () => {
    await answerInTheDock();
    await door(TONIGHT);
    expect(moves()).toBe(0);
  });

  it('nor does a choice made before the door', async () => {
    await answerInTheDock();
    await press('ask-plan-this-2');
    await door(TONIGHT);
    expect(moves()).toBe(0);
  });

  it('a choice made after the door flies to its pick', async () => {
    await answerInTheDock();
    await door(TONIGHT);
    await press('ask-plan-this-2');
    expect(fakeMap.flyToCalls).toHaveLength(1);
    expect(fakeMap.flyToBoundsCalls).toHaveLength(0);
  });

  it('an answer that lands after the door is fitted', async () => {
    await dockOpen();
    await door(TONIGHT);
    await sendQuestion('Where?');
    await screen.findByTestId('ask-picks');
    expect(fakeMap.flyToBoundsCalls).toHaveLength(1);
  });

  it('an answer put back by a refusal, after the door, is not fitted over it', async () => {
    await answerInTheDock();
    const { refuse } = await askThenUseADoor();
    await refuse();
    await screen.findByTestId('ask-picks');
    expect(moves()).toBe(0);
  });

  it('a new answer to a question that was out when the door landed is fitted', async () => {
    await answerInTheDock();
    const { reply } = await askThenUseADoor();
    await reply(twoPicks());
    await screen.findByTestId('ask-picks');
    expect(fakeMap.flyToBoundsCalls).toHaveLength(1);
  });

  const refuseAQuestion = async () => {
    // Refused after the question has been drawn as busy, as a real reply is.
    let refuse;
    ask.mockReturnValueOnce(new Promise((resolve, reject) => { refuse = reject; }));
    await sendQuestion('One more?');
    await act(async () => { refuse(new AskApiError({ status: 429, code: 'RATE_LIMITED', error: 'Slow down.' })); });
    await screen.findByTestId('ask-picks');
  };

  it('a refusal with no door leaves a waiting answer to be fitted', async () => {
    await answerInTheDock();
    await refuseAQuestion();
    await door({});
    expect(fakeMap.flyToBoundsCalls).toHaveLength(1);
  });

  it('a door during one question does not spend the answer a later refusal puts back', async () => {
    await dockOpen();
    let reply;
    ask.mockReturnValueOnce(new Promise((resolve) => { reply = resolve; }));
    await sendQuestion('Where?');
    await door(TONIGHT);
    closeMapView();
    await paneBox(0, 0);
    await reply(twoPicks());
    await screen.findByTestId('ask-picks');
    await refuseAQuestion();
    expect(moves()).toBe(0);
    await door({});
    await paneBox(800, 500);
    expect(fakeMap.flyToBoundsCalls).toHaveLength(1);
  });

  /** The map's chunk has not arrived when the door is pressed; `arrive` delivers it. */
  function slowMap() {
    let deliver;
    const Pane = lazy(() => new Promise((resolve) => { deliver = resolve; }));
    const arrive = () => act(async () => { deliver({ default: WindowFirstMapPane }); });
    return { Pane, arrive };
  }
  const pressWhileLoading = (request) => act(async () => { openMapView(request); });

  it('an answer that lands while the map is still loading is fitted', async () => {
    const slow = slowMap();
    await dockOpen(slow.Pane);
    await pressWhileLoading(TONIGHT);
    await sendQuestion('Where?');
    await slow.arrive();
    await screen.findByTestId('ask-picks');
    expect(fakeMap.flyToBoundsCalls).toHaveLength(1);
  });

  it('a waiting answer and a choice older than a slow door still give way to it', async () => {
    const slow = slowMap();
    await answerInTheDock(slow.Pane);
    await press('ask-plan-this-2');
    await pressWhileLoading(TONIGHT);
    await slow.arrive();
    expect(pill()).toHaveTextContent(/sunset/i);
    expect(moves()).toBe(0);
  });

  // The pane has no box while the answer lands (the view closed, or something over it), so it is not fitted then.
  it.each([
    ['reopens a hidden map', () => closeMapView()],
    ['is used with the view still open', () => {}],
  ])('a door that %s beats an answer that landed unfitted', async (_name, leave) => {
    await dockOpen();
    await door(TONIGHT);
    leave();
    await paneBox(0, 0);
    await sendQuestion('Where?');
    await screen.findByTestId('ask-picks');
    await door(TONIGHT);
    await paneBox(800, 500);
    expect(moves()).toBe(0);
  });

  it('a Ready answer tapped before a door, and landing after it, is fitted', async () => {
    await dockOpen();
    await press('ask-ready-BEST_NEXT');
    await door(TONIGHT);
    await screen.findByTestId('ask-picks');
    await waitFor(() => expect(fakeMap.flyToBoundsCalls).toHaveLength(1));
  });

  it('a resize after a door does not put the picks’ fit back', async () => {
    const listened = vi.spyOn(fakeMap, 'on');
    const refit = vi.spyOn(fakeMap, 'fitBounds');
    await answerInTheDock();
    await door({});
    await door(TONIGHT);
    await act(async () => {
      listened.mock.calls.filter(([name]) => name === 'resize').forEach(([, handler]) => handler());
      await new Promise((resolve) => { setTimeout(resolve, SETTLE_REFIT_MS + 50); });
    });
    expect(refit).not.toHaveBeenCalled();
  });
});

describe('Show on map, from the tablet’s Ask sheet over the map view, through the real shell', () => {
  beforeEach(async () => {
    // The Ask sheet is a lazy chunk; loaded here so a busy machine cannot outlast the wait for its first control.
    await import('../components/ask/AskSheet.jsx');
    mockIsMobile = false;
    mockRealSheet = true;
    installViewport(800);
    // The map's frame has no box while its view is hidden, as a browser's does.
    for (const side of ['offsetWidth', 'offsetHeight']) {
      Object.defineProperty(fakeMap.container, side, {
        configurable: true, get: () => (document.querySelector('[data-map-screen]')?.hidden ? 0 : 500),
      });
    }
  });
  afterEach(() => {
    mockRealSheet = false;
    resetViewport();
  });

  /** A Ready answer in Ask's sheet, over the open map view. */
  async function askOverTheMap() {
    render(<Host onOpenSettings={vi.fn()} />);
    await waitFor(() => expect(ask$?.availability).toBe('on'));
    openMapView();
    await screen.findByTestId('map-screen-title');
    await paneBox(800, 500);
    await act(async () => { fireEvent.click(screen.getByTestId('ask-field')); });
    ask.mockResolvedValue(ownResponse({ events: [] }));
    await act(async () => { fireEvent.click(await screen.findByTestId('ask-ready-BEST_NEXT')); });
    await screen.findByTestId('ask-picks');
  }

  async function showOnMapFromTheSheet() {
    await askOverTheMap();
    // Held: the sheet is modal over the map.
    expect(fakeMap.flyToBoundsCalls).toHaveLength(0);
    await act(async () => { fireEvent.click(screen.getByTestId('ask-plan-this-1')); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Show on map/ })); });
  }

  /** A Ready answer whose pick is tomorrow's sunrise, not the window the map is on. */
  const answerWithSunrise = () => {
    const ready = readyResponse();
    ready.questions[0].answer.picks = [pick({ date: TOMORROW, targetType: 'SUNRISE', windowId: `${TOMORROW}_sunrise` })];
    getReady.mockResolvedValue(ready);
  };

  // The control for the tests below: while the view is open, the modal sheet over it does hold the pane.
  it('⚠️ holds the pick’s window and camera while the view is open under the sheet', async () => {
    answerWithSunrise();

    await askOverTheMap();

    expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
    expect(screen.getByTestId('map-screen-title')).not.toHaveTextContent(/sunrise/i);
    expect(fakeMap.flyToBoundsCalls).toHaveLength(0);
  });

  it('closes the sheet and keeps the map view open at the pick’s window', async () => {
    answerWithSunrise();

    await showOnMapFromTheSheet();

    expect(screen.queryByRole('dialog', { name: /Ask PhotoCast/ })).toBeNull();
    expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
    expect(screen.getByTestId('map-screen-title')).toHaveTextContent(/sunrise/i);
    expect(ask$.phase).toBe('plan');
  });
});

/**
 * The place question button on each surface (ask-question-buttons-plan.md B4, B5): the pane publishes the last place
 * opened in this map visit, and the dock and the phone's Ask section offer it. Opening Ask on a phone clears the open
 * place, and in the dock an open place covers Ask, so neither could show it if the open one were read.
 */
describe('the place question button, on each surface, through the real shell and pane', () => {
  const door = (locationName, nonce) => ({
    source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, minRating: null, limitMinutes: null,
    locationName, nonce,
  });
  const openPlace = async (locationName, nonce) => {
    await act(async () => {
      pressDoor(door(locationName, nonce));
      openMapView();
    });
    expect(await screen.findByTestId('map-callout')).toHaveTextContent(locationName);
  };
  const placeButton = () => screen.queryByTestId('ask-question-button-place');

  async function signedIn() {
    render(<Host onOpenSettings={vi.fn()} />);
    await waitFor(() => expect(ask$?.availability).toBe('on'));
  }

  it('on the phone: open a place, open Ask, and it is offered; another replaces it; closing the map drops it', async () => {
    await signedIn();
    await openPlace('Whitby', 1);

    await act(async () => { fireEvent.click(screen.getByTestId('wf-map-peek-btn-ask')); });

    expect(screen.queryByTestId('map-callout')).toBeNull();
    expect(await screen.findByRole('button', { name: 'How is Whitby?' })).toBe(placeButton());

    await openPlace('Saltburn', 2);
    await act(async () => { fireEvent.click(screen.getByTestId('wf-map-peek-btn-ask')); });
    expect(await screen.findByRole('button', { name: 'How is Saltburn?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'How is Whitby?' })).toBeNull();

    closeMapView();
    await act(async () => {});
    openMapView();
    await screen.findByTestId('wf-map-peek');
    if (mode() !== 'expanded') {
      await act(async () => { fireEvent.click(screen.getByTestId('wf-map-peek-btn-ask')); });
    }
    expect(mode()).toBe('expanded');
    expect(await screen.findByTestId('ask-question-button-home')).toBeInTheDocument();
    expect(placeButton()).toBeNull();
  });

  it('is absent on This week, whatever was opened on the map', async () => {
    installViewport(390);
    await signedIn();
    await openPlace('Whitby', 1);
    closeMapView();

    await act(async () => { fireEvent.click(screen.getByTestId('ask-bar')); });

    expect(await screen.findByTestId('ask-question-button-home')).toBeInTheDocument();
    expect(placeButton()).toBeNull();
    resetViewport();
  });

  it('in the dock: open a place, Back to Ask, and it is offered', async () => {
    mockIsMobile = false;
    installViewport(1280);
    try {
      await signedIn();
      openMapView();
      await screen.findByTestId('map-screen-title');
      await paneBox(800, 500);
      await act(async () => { fireEvent.click(screen.getByTestId('ask-field')); });
      await screen.findByTestId('ask-dock');
      expect(placeButton()).toBeNull();

      await openPlace('Whitby', 1);
      await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /Back to Ask/ })); });

      expect(screen.queryByTestId('map-callout')).toBeNull();
      expect(await screen.findByRole('button', { name: 'How is Whitby?' })).toBeInTheDocument();
    } finally {
      resetViewport();
    }
  });
});
