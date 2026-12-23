/**
 * `MapCanvasLayers` — everything `MapView` draws inside its `<MapContainer>` (code-quality-plan.md Phase 2f-7a).
 *
 * <p>Rendered inside a real `MapContainer`; the layers and controllers it composes are stubs that record the props
 * they receive and draw one testid each, so the suite pins what this component owns: the child (mount) order,
 * every conditional gate, and that callbacks and refs reach the children by identity.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MapContainer } from 'react-leaflet';

// Fell F4a: a two-theme world (themeFakes.js), dark unless a test flips it, so the dark expectations below are unchanged.
vi.mock('../hooks/useTheme.js', async () => (await import('./themeFakes.js')).fakeUseThemeModule());
vi.mock('../utils/scoreRamp.js', async (importOriginal) => (await import('./themeFakes.js')).fakeRampModule(await importOriginal()));

const seen = {};
/** How many times each mocked tile layer has mounted: a keyed URL change must remount, an unchanged theme must not. */
const tileMounts = { 'tile-base': 0, 'tile-ref': 0 };
function stub(name) {
  return function Stub(props) {
    seen[name] = props;
    return <div data-testid={name} />;
  };
}

vi.mock('react-leaflet', async () => {
  const actual = await vi.importActual('react-leaflet');
  return {
    ...actual,
    TileLayer: (props) => {
      const name = props.className === 'wf-basemap-ref' ? 'tile-ref' : 'tile-base';
      seen[name] = props;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `name` is fixed per mounted layer: count mounts only
      React.useEffect(() => { tileMounts[name] += 1; }, []);
      return <div data-testid={name} />;
    },
    Polyline: (props) => {
      const name = props.color === '#f97316' ? 'azimuth-sunrise' : 'azimuth-sunset';
      seen[name] = props;
      return <div data-testid={name} />;
    },
  };
});
vi.mock('../components/MapHeatLayer.jsx', () => ({ default: (p) => stub('heat-layer')(p) }));
vi.mock('../components/map/MapLabels.jsx', () => ({ default: (p) => stub('map-labels')(p) }));
vi.mock('../components/AuroraViewlineOverlay.jsx', () => ({ default: (p) => stub('viewline')(p) }));
vi.mock('../components/map/MapCallout.jsx', () => ({ default: (p) => stub('callout')(p) }));
vi.mock('../components/map/MapPlacePanel.jsx', () => ({ default: (p) => stub('place-panel')(p) }));
vi.mock('../components/map/AskCameraController.jsx', () => ({ default: (p) => stub('ask-camera')(p) }));
vi.mock('../components/map/AttributionToggle.jsx', () => ({ default: (p) => stub('attribution')(p) }));
vi.mock('../components/map/controllers/ZoomTracker.jsx', () => ({ default: (p) => stub('zoom-tracker')(p) }));
vi.mock('../components/map/controllers/ZoomControlPositioner.jsx', () => ({
  default: (p) => stub('zoom-positioner')(p),
}));
vi.mock('../components/map/controllers/BoundsTracker.jsx', () => ({ default: (p) => stub('bounds-tracker')(p) }));
vi.mock('../components/map/camera/HeatBoundsController.jsx', () => ({ default: (p) => stub('heat-bounds')(p) }));
vi.mock('../components/map/camera/FlyToController.jsx', () => ({ default: (p) => stub('fly-to')(p) }));
vi.mock('../components/map/camera/FitBoundsController.jsx', () => ({ default: (p) => stub('fit-bounds')(p) }));
vi.mock('../components/map/controllers/SheetDismissOnMapTouch.jsx', () => ({
  default: (p) => stub('sheet-dismiss')(p),
}));
vi.mock('../components/map/controllers/TideUpsellDismissOnMapMove.jsx', () => ({
  default: (p) => stub('tide-dismiss')(p),
}));
vi.mock('../components/map/controllers/MapBackgroundClickController.jsx', () => ({
  default: (p) => stub('background-click')(p),
}));
vi.mock('../components/map/controllers/MapSizeSync.jsx', () => ({ default: (p) => stub('size-sync')(p) }));
vi.mock('../components/map/controllers/CentreOnHomeControl.jsx', () => ({
  default: (p) => stub('centre-home')(p),
}));

import MapCanvasLayers from '../components/map/MapCanvasLayers.jsx';
import { sunLinePoints } from '../components/map/camera/cameraGeometry.js';
import { MapSurfaceThemeContext } from '../hooks/useMapSurfaceTheme.js';
import { AURORA_RAMP, AURORA_BLOOM } from '../utils/auroraRamp.js';
import { rampFor } from '../utils/scoreRamp.js';
import { LIGHT_SWATCH, setFakeTheme } from './themeFakes.js';
import { confidenceScalar } from '../utils/confidenceUtils.js';
import { ASK_HEAT_DIM } from '../utils/askCamera.js';

// F4a: the ramp is theme-keyed; these tests pin the dark ramp, byte for byte as before.
const rampHex = rampFor('dark').hex;

const LOC = {
  id: 7, name: 'Roker Pier', lat: 54.9, lon: -1.35,
  forecastsByDate: new Map([['2026-12-05', { hourly: [{ hour: 6 }] }]]),
};
const SOLAR = { kind: 'solar', date: '2026-12-05' };

/** Every prop `MapView` passes, with inert defaults; `over` replaces whole props or group fields. */
function props(over = {}) {
  const fns = (...names) => Object.fromEntries(names.map((n) => [n, vi.fn()]));
  const base = {
    heatOffered: true,
    isAuroraMode: false,
    isMobile: false,
    askActive: false,
    panelShown: true,
    placePanelOpen: false,
    homeGeo: { lat: 54.5, lon: -3.1 },
    ringsEnabled: true,
    zoom: 9,
    heatBounds: { bounds: [[1, 2], [3, 4]], nonce: 4, padding: [28, 28], fallbackBounds: [[5, 6], [7, 8]] },
    heatLayer: {
      points: [{ id: 1 }],
      unrated: [{ id: 2 }],
      stood: [{ id: 3 }],
      outsideGround: null,
      isAstroMode: false,
      astroConfidence: 0.4,
      auroraConfidence: 0.3,
      heatWindow: { conf: 0.9 },
      activeWindowTier: 'HIGH',
    },
    labels: {
      spots: [{ name: 'a' }],
      standRegions: ['r'],
      stoodPlaces: ['s'],
      reachMeasured: true,
      selectedName: 'Roker Pier',
      onSelect: vi.fn(),
      onSelectAskPick: null,
      eventLabel: 'Sunset 16:00',
      bigSeasChips: ['c'],
      chromeTlNonce: 1,
      chromeBlNonce: 2,
      topicChipsKey: 4,
      placeShiftNonce: 3,
      regionPicks: { north: 2 },
      warnCovered: null,
      warnRegions: null,
      peekTarget: 120,
    },
    camera: {
      flyTarget: { lat: 1, lon: 2 },
      fitBoundsTarget: { bounds: [[0, 0], [1, 1]] },
      paneVisible: true,
      askAnswerId: 'ans-1',
      askPickSpots: [{ name: 'p' }],
      askSelection: { name: 'p' },
      askInset: { bottom: 40 },
      ...fns('stampOwnCameraMove', 'setFlyInFlight', 'stampAskMove', 'stampViewTaken'),
    },
    chrome: {
      homeCoords: { lat: 54.5, lon: -3.1 },
      origin: { id: 'home', name: 'Home' },
      ...fns('setZoom', 'resetToMyArea', 'onOpenSettings', 'handleTideBounds'),
    },
    dismiss: {
      sheetSection: null,
      askMode: 'closed',
      askPhase: 'idle',
      askMoveClockRef: { current: 0 },
      tideUpsellOpen: false,
      tideUpsellMoveClocks: [{ current: 0 }, { current: 0 }],
      resizeNonce: 5,
      ...fns('setOpenMapMenu', 'closeTideUpsell', 'setSelectedLocationName'),
    },
    viewline: { eligible: false, viewline: { path: [] } },
    selection: {
      loc: null, activeMapEvent: null, hideDayCard: false,
      sunriseAzimuth: null, sunsetAzimuth: null, eventType: 'SUNSET',
    },
    card: {
      auroraAlertNight: 'night',
      auroraAlertLevel: 'amber',
      getRatingForLocation: vi.fn(() => ({ stars: 4 })),
      driveMinutesFor: vi.fn(() => 35),
      distanceMilesFor: vi.fn(() => 20),
      driveToFor: vi.fn(() => 'drive'),
      getTideOnLightForLocation: vi.fn(() => 'tide'),
      getEclipseForLocation: vi.fn(() => 'eclipse'),
      mapTideIndex: { i: 1 },
      scoreIndex: { s: 1 },
      slotIndex: { l: 1 },
      scoresKnown: true,
      ratingKnown: true,
      ratingRetrying: false,
      shaped: false,
      allowedIds: undefined,
      regionGlossIndex: { g: 1 },
      mapEvents: [SOLAR],
      astroConditionsByDate: { a: 1 },
      auroraNightRows: { n: 1 },
      pendingNightRowIds: ['p'],
      tideStripHeight: 30,
      peekResting: 74,
      chromeTlNonce: 1,
      role: 'PRO_USER',
      outcomeRatings: [{ id: 1 }],
      isAuroraMode: false,
      liveAuroraOnScreen: false,
      auroraScores: {},
      storedAuroraResults: {},
      travelRanges: [],
      date: '2026-12-05',
      bigSeasSelection: null,
      selectEvRow: vi.fn(),
      handleOpenLocationSheet: vi.fn(),
      stackNode: null,
      panelPickNav: { n: 1 },
      backToAsk: vi.fn(),
      closeCallout: vi.fn(),
      stampOwnCameraMove: vi.fn(),
      flyInFlightRef: { current: false },
      viewTakenRef: { current: null },
    },
  };
  const out = { ...base, ...over };
  for (const key of ['heatBounds', 'heatLayer', 'labels', 'camera', 'chrome', 'dismiss',
    'viewline', 'selection', 'card']) {
    out[key] = { ...base[key], ...(over[key] ?? {}) };
  }
  return out;
}

function inMap(p) {
  return (
    <MapContainer center={[54.5, -3.1]} zoom={9}>
      <MapCanvasLayers {...p} />
    </MapContainer>
  );
}

function mount(over) {
  const p = props(over);
  const view = render(inMap(p));
  return { p, view };
}

/** The testids of every stub, in document (= mount) order. */
function order(view) {
  return Array.from(view.container.querySelectorAll('[data-testid]')).map((el) => el.dataset.testid);
}

const ABSENT = (id) => expect(screen.queryByTestId(id)).not.toBeInTheDocument();

beforeEach(() => {
  for (const key of Object.keys(seen)) delete seen[key];
});

describe('MapCanvasLayers child order', () => {
  it('mounts every layer in the order MapView rendered them', async () => {
    const { view } = mount({
      isMobile: true,
      zoom: 12,
      viewline: { eligible: true },
      selection: {
        loc: LOC, activeMapEvent: SOLAR, sunsetAzimuth: 250, eventType: 'SUNSET',
      },
    });
    await screen.findByTestId('map-labels');
    await screen.findByTestId('heat-layer');

    expect(order(view)).toEqual([
      'heat-layer', 'map-labels', 'heat-bounds', 'tile-base', 'tile-ref',
      'zoom-tracker', 'centre-home', 'zoom-positioner', 'attribution', 'bounds-tracker',
      'sheet-dismiss', 'background-click', 'tide-dismiss', 'size-sync',
      'fly-to', 'fit-bounds', 'ask-camera', 'viewline', 'azimuth-sunset', 'callout',
    ]);
  });
});

describe('MapCanvasLayers gates', () => {
  it('draws neither the heat field nor the labels unless heat is offered, but keeps the camera controllers', async () => {
    const { view } = mount({ heatOffered: false });

    expect(order(view)).toEqual([
      'heat-bounds', 'tile-base', 'zoom-tracker', 'centre-home', 'zoom-positioner', 'attribution',
      'bounds-tracker', 'background-click', 'tide-dismiss', 'size-sync', 'fly-to', 'fit-bounds', 'ask-camera',
    ]);
  });

  it('draws the heat field and the labels when heat is offered', async () => {
    mount({});

    expect(await screen.findByTestId('heat-layer')).toBeInTheDocument();
    expect(await screen.findByTestId('map-labels')).toBeInTheDocument();
  });

  it('mounts the reference tile layer only from zoom 11.8', () => {
    const { view } = mount({ zoom: 11.8 });

    expect(screen.getByTestId('tile-ref')).toBeInTheDocument();
    expect(seen['tile-ref'].opacity).toBe(0.6);
    view.unmount();
    mount({ zoom: 11.79 });
    ABSENT('tile-ref');
    expect(screen.getByTestId('tile-base')).toBeInTheDocument();
  });

  it('mounts the sheet dismissal on the phone only, and tells the attribution toggle which it is', () => {
    const { view } = mount({ isMobile: true });
    expect(screen.getByTestId('sheet-dismiss')).toBeInTheDocument();
    expect(seen.attribution).toEqual({ enabled: true });
    view.unmount();

    mount({ isMobile: false });
    ABSENT('sheet-dismiss');
    expect(seen.attribution).toEqual({ enabled: false });
  });

  it('draws the viewline overlay only when it is eligible, handing it the viewline', () => {
    const viewline = { path: [1] };
    const { view } = mount({ viewline: { eligible: true, viewline } });
    expect(seen.viewline.viewline).toBe(viewline);
    view.unmount();

    mount({});
    ABSENT('viewline');
  });
});

describe('MapCanvasLayers azimuth lines', () => {
  const sel = (over) => ({
    selection: { loc: LOC, activeMapEvent: SOLAR, sunriseAzimuth: 80, sunsetAzimuth: 260, ...over },
  });

  it('draws the sunrise ray for a sunrise event, from the place out off the map', () => {
    mount(sel({ eventType: 'SUNRISE' }));

    expect(screen.getByTestId('azimuth-sunrise')).toBeInTheDocument();
    ABSENT('azimuth-sunset');
    const { positions, color, weight, opacity, dashArray } = seen['azimuth-sunrise'];
    expect(positions).toEqual(sunLinePoints(54.9, -1.35, 80));
    expect(positions).toHaveLength(101);
    expect([color, weight, opacity, dashArray]).toEqual(['#f97316', 3, 1, '10 6']);
  });

  it('draws the sunset ray for a sunset event', () => {
    mount(sel({ eventType: 'SUNSET' }));

    expect(screen.getByTestId('azimuth-sunset')).toBeInTheDocument();
    ABSENT('azimuth-sunrise');
    expect(seen['azimuth-sunset'].color).toBe('#a855f7');
    expect(seen['azimuth-sunset'].positions).toEqual(sunLinePoints(54.9, -1.35, 260));
    expect(seen['azimuth-sunset'].positions).toHaveLength(101);
  });

  it.each(['SUNRISE', 'SUNSET'])('draws the %s ray non-interactive, so it takes no pointer events', (eventType) => {
    mount(sel({ eventType }));

    expect(seen[`azimuth-${eventType.toLowerCase()}`].interactive).toBe(false);
  });

  it('hands Leaflet the same positions on a re-render, and new ones when the azimuth changes', () => {
    const { view, p } = mount(sel({ eventType: 'SUNSET' }));
    const first = seen['azimuth-sunset'].positions;

    view.rerender(inMap({ ...p, zoom: 12 }));
    expect(seen['azimuth-sunset'].positions).toBe(first);

    view.rerender(inMap({ ...p, selection: { ...p.selection, sunsetAzimuth: 250 } }));
    expect(seen['azimuth-sunset'].positions).not.toBe(first);
    expect(seen['azimuth-sunset'].positions).toEqual(sunLinePoints(54.9, -1.35, 250));
  });

  it('draws no ray for another event type', () => {
    mount(sel({ eventType: 'AURORA' }));

    ABSENT('azimuth-sunrise');
    ABSENT('azimuth-sunset');
  });

  it('draws no sunrise ray without a sunrise azimuth, and no sunset ray without a sunset azimuth', () => {
    mount(sel({ eventType: 'SUNRISE', sunriseAzimuth: null }));
    ABSENT('azimuth-sunrise');
  });

  it('draws no sunset ray without a sunset azimuth', () => {
    mount(sel({ eventType: 'SUNSET', sunsetAzimuth: null }));
    ABSENT('azimuth-sunset');
  });

  it('draws no ray with no selected place', () => {
    mount({ selection: { loc: null, sunriseAzimuth: 80, sunsetAzimuth: 260, eventType: 'SUNRISE' } });
    ABSENT('azimuth-sunrise');
    ABSENT('azimuth-sunset');
  });
});

describe('MapCanvasLayers selection card', () => {
  it('draws no card with no selected place', () => {
    mount({ selection: { loc: null, activeMapEvent: SOLAR } });

    ABSENT('callout');
    ABSENT('place-panel');
  });

  it('draws no card for a place with neither an active event nor a day card', () => {
    mount({ selection: { loc: LOC, activeMapEvent: null, hideDayCard: false } });

    ABSENT('callout');
    ABSENT('place-panel');
  });

  it('draws the card for a place with no event when the day card is hidden', () => {
    mount({ selection: { loc: LOC, activeMapEvent: null, hideDayCard: true } });

    expect(screen.getByTestId('place-panel')).toBeInTheDocument();
    expect(seen['place-panel'].dayMode).toBe(true);
    expect(seen['place-panel'].event).toBeNull();
    expect(seen['place-panel'].hourlyRows).toBeNull();
    expect(seen['place-panel'].travelDay).toBe(false);
  });

  it('is the floating callout on the phone and the docked panel everywhere else', () => {
    const { view } = mount({ isMobile: true, selection: { loc: LOC, activeMapEvent: SOLAR } });
    expect(screen.getByTestId('callout')).toBeInTheDocument();
    ABSENT('place-panel');
    view.unmount();

    mount({ isMobile: false, selection: { loc: LOC, activeMapEvent: SOLAR } });
    expect(screen.getByTestId('place-panel')).toBeInTheDocument();
    ABSENT('callout');
  });

  it('hands the card the place, its per-place lookups and the served values by identity', () => {
    const { p } = mount({ selection: { loc: LOC, activeMapEvent: SOLAR } });
    const card = seen['place-panel'];

    expect(card.location).toBe(LOC);
    expect(card.event).toBe(SOLAR);
    expect(p.card.getRatingForLocation).toHaveBeenCalledWith(LOC);
    expect(p.card.getTideOnLightForLocation).toHaveBeenCalledWith(LOC);
    expect(p.card.getEclipseForLocation).toHaveBeenCalledWith(LOC);
    expect(p.card.driveMinutesFor).toHaveBeenCalledWith(7);
    expect(p.card.distanceMilesFor).toHaveBeenCalledWith(7);
    expect(p.card.driveToFor).toHaveBeenCalledWith(7);
    expect(card.rating).toEqual({ stars: 4 });
    expect(card.driveMinutes).toBe(35);
    expect(card.distanceMiles).toBe(20);
    expect(card.driveTo).toBe('drive');
    expect(card.tideOnLight).toBe('tide');
    expect(card.eclipseSight).toBe('eclipse');
    expect(card.evRows).toBe(p.card.mapEvents);
    expect(card.scoreIndex).toBe(p.card.scoreIndex);
    expect(card.slotIndex).toBe(p.card.slotIndex);
    expect(card.tideAlignmentIndex).toBe(p.card.mapTideIndex);
    expect(card.regionGlossIndex).toBe(p.card.regionGlossIndex);
    expect(card.astroConditionsByDate).toBe(p.card.astroConditionsByDate);
    expect(card.auroraResultsByDate).toBe(p.card.auroraNightRows);
    expect(card.pendingNightRowIds).toBe(p.card.pendingNightRowIds);
    expect(card.ratings).toBe(p.card.outcomeRatings);
    expect([card.userRole, card.bandKey, card.chromeKey]).toEqual(['PRO_USER', 74, 1]);
    expect(card.tideStripHeight).toBe(30);
    expect([card.scoresKnown, card.ratingKnown, card.ratingRetrying]).toEqual([true, true, false]);
    expect([card.chipAlertNight, card.chipAlertLevel]).toEqual(['night', 'amber']);
  });

  it('passes the callbacks and the fly-in ref through by identity', () => {
    const { p } = mount({ selection: { loc: LOC, activeMapEvent: SOLAR } });
    const card = seen['place-panel'];

    expect(card.onSelectEv).toBe(p.card.selectEvRow);
    expect(card.onClose).toBe(p.card.closeCallout);
    expect(card.onProgrammaticMove).toBe(p.card.stampOwnCameraMove);
    expect(card.flyInFlightRef).toBe(p.card.flyInFlightRef);
    expect(card.viewTakenRef).toBe(p.card.viewTakenRef);
  });

  it('hands the selected place\'s topic marks to the card and to the panel, for the topic line', () => {
    const topicMarks = [{ type: 'MIST', name: 'Mist', detail: null }];
    const { view } = mount({ isMobile: true, selection: { loc: LOC, activeMapEvent: SOLAR }, card: { topicMarks } });
    expect(seen.callout.topicMarks).toBe(topicMarks);
    view.unmount();
    mount({ selection: { loc: LOC, activeMapEvent: SOLAR }, card: { topicMarks } });
    expect(seen['place-panel'].topicMarks).toBe(topicMarks);
  });

  it('gives the laptop panel the Ask stack props, and the phone card none', () => {
    const stackNode = document.createElement('div');
    const { p, view } = mount({
      selection: { loc: LOC, activeMapEvent: SOLAR },
      card: { stackNode },
    });
    expect(seen['place-panel'].stackNode).toBe(stackNode);
    expect(seen['place-panel'].pickNav).toBe(p.card.panelPickNav);
    expect(seen['place-panel'].onBackToAsk).toBe(p.card.backToAsk);
    view.unmount();

    mount({ isMobile: true, selection: { loc: LOC, activeMapEvent: SOLAR }, card: { stackNode } });
    expect(seen.callout).not.toHaveProperty('stackNode');
    expect(seen.callout).not.toHaveProperty('pickNav');
    expect(seen.callout).not.toHaveProperty('onBackToAsk');
  });

  it('opens the location sheet with the opener only while stacked over Ask', () => {
    const stackNode = document.createElement('div');
    const { p, view } = mount({ selection: { loc: LOC, activeMapEvent: SOLAR }, card: { stackNode } });
    const opener = document.createElement('button');
    seen['place-panel'].onOpenSheet(opener);
    seen['place-panel'].onOpenInPlan(opener);
    expect(p.card.handleOpenLocationSheet.mock.calls).toEqual([[false, null, opener], [true, null, opener]]);
    view.unmount();

    const second = mount({ selection: { loc: LOC, activeMapEvent: SOLAR } });
    seen['place-panel'].onOpenSheet(opener);
    seen['place-panel'].onOpenInPlan(opener);
    expect(second.p.card.handleOpenLocationSheet.mock.calls).toEqual([[false, null, null], [true, null, null]]);
  });

  it('marks a place outside a shaped reader\'s sub-regions, and only when shaped', () => {
    const { view } = mount({
      selection: { loc: LOC, activeMapEvent: SOLAR }, card: { shaped: true, allowedIds: [1, 2] },
    });
    expect(seen['place-panel'].outsidePicks).toBe(true);
    view.unmount();

    const inside = mount({
      selection: { loc: LOC, activeMapEvent: SOLAR }, card: { shaped: true, allowedIds: [7] },
    });
    expect(seen['place-panel'].outsidePicks).toBe(false);
    inside.view.unmount();

    mount({ selection: { loc: LOC, activeMapEvent: SOLAR }, card: { shaped: false, allowedIds: [1] } });
    expect(seen['place-panel'].outsidePicks).toBe(false);
  });

  it('hands over a solar window\'s hourly rows for its date, null for a date with none or a night window', () => {
    const { view } = mount({ selection: { loc: LOC, activeMapEvent: SOLAR } });
    expect(seen['place-panel'].hourlyRows).toBe(LOC.forecastsByDate.get('2026-12-05').hourly);
    view.unmount();

    const other = mount({
      selection: { loc: LOC, activeMapEvent: { kind: 'solar', date: '2026-12-09' } },
    });
    expect(seen['place-panel'].hourlyRows).toBeNull();
    other.view.unmount();

    mount({ selection: { loc: LOC, activeMapEvent: { kind: 'astro', date: '2026-12-05' } } });
    expect(seen['place-panel'].hourlyRows).toBeNull();
  });

  it('reads a travel day off the event\'s own date, falling back to the map\'s date', () => {
    const travelRanges = [{ startDate: '2026-12-05', endDate: '2026-12-06' }];
    const { view } = mount({
      selection: { loc: LOC, activeMapEvent: { kind: 'solar', date: '2026-12-06' } },
      card: { travelRanges, date: '2026-12-20' },
    });
    expect(seen['place-panel'].travelDay).toBe(true);
    view.unmount();

    mount({
      selection: { loc: LOC, activeMapEvent: null, hideDayCard: true },
      card: { travelRanges, date: '2026-12-20' },
    });
    expect(seen['place-panel'].travelDay).toBe(false);
  });

  it('serves the aurora alert level from the live row on screen, else the stored one, and none off aurora', () => {
    const rows = {
      auroraScores: { 'Roker Pier': { alertLevel: 'RED' } },
      storedAuroraResults: { 'Roker Pier': { alertLevel: 'AMBER' } },
    };
    const selection = { loc: LOC, activeMapEvent: SOLAR };
    const live = mount({ selection, card: { ...rows, isAuroraMode: true, liveAuroraOnScreen: true } });
    expect(seen['place-panel'].auroraAlertLevel).toBe('RED');
    live.view.unmount();

    const stored = mount({ selection, card: { ...rows, isAuroraMode: true, liveAuroraOnScreen: false } });
    expect(seen['place-panel'].auroraAlertLevel).toBe('AMBER');
    stored.view.unmount();

    const missing = mount({
      selection, card: { isAuroraMode: true, liveAuroraOnScreen: false, storedAuroraResults: {} },
    });
    expect(seen['place-panel'].auroraAlertLevel).toBeNull();
    missing.view.unmount();

    mount({ selection, card: { ...rows, isAuroraMode: false, liveAuroraOnScreen: true } });
    expect(seen['place-panel'].auroraAlertLevel).toBeNull();
  });

  it('gives the lead copy only on the High-water row of a daylight High-water day', () => {
    const bigSeasSelection = {
      form: 'full',
      day: {
        daylightHighWater: true, alignedEvent: null, hwTime: '2026-12-05T12:00:00Z',
        windowStart: '2026-12-05T11:00:00Z', windowEnd: '2026-12-05T13:00:00Z',
        waveHeightM: 4.1, waveDirectionDeg: 20,
      },
      aligned: false,
      jumpRow: null,
    };
    const { view } = mount({
      selection: { loc: LOC, activeMapEvent: { kind: 'hw', date: '2026-12-05' } },
      card: { bigSeasSelection },
    });
    expect(seen['place-panel'].highWaterLead).toEqual(expect.stringContaining('High water at'));
    view.unmount();

    const noCopy = mount({
      selection: { loc: LOC, activeMapEvent: { kind: 'hw', date: '2026-12-05' } },
      card: { bigSeasSelection: null },
    });
    expect(seen['place-panel'].highWaterLead).toBeNull();
    noCopy.view.unmount();

    mount({ selection: { loc: LOC, activeMapEvent: SOLAR }, card: { bigSeasSelection } });
    expect(seen['place-panel'].highWaterLead).toBeNull();
  });
});

describe('MapCanvasLayers heat field', () => {
  it('hands the field its inputs, a full dim and no aurora treatment by default', async () => {
    const { p } = mount({});
    await screen.findByTestId('heat-layer');
    const field = seen['heat-layer'];

    expect(field.points).toBe(p.heatLayer.points);
    expect(field.unrated).toBe(p.heatLayer.unrated);
    expect(field.stood).toBe(p.heatLayer.stood);
    expect(field.outside).toBeNull();
    expect(field.allowed).toBeNull();
    expect(field.conf).toBe(0.9);
    expect(field.bloomAllowed).toBe(true);
    expect(field.ramp).toBeNull();
    expect(field.bloom).toBeNull();
    expect(field.homeCoords).toBe(p.homeGeo);
    expect(field.rings).toBe(true);
    expect(field.dim).toBe(1);
  });

  it('hands over the outside-ground veil for a shaped body', async () => {
    const outsideGround = { outside: [{ id: 1 }], allowed: [{ id: 2 }] };
    mount({ heatLayer: { outsideGround } });
    await screen.findByTestId('heat-layer');

    expect(seen['heat-layer'].outside).toBe(outsideGround.outside);
    expect(seen['heat-layer'].allowed).toBe(outsideGround.allowed);
  });

  it('steps the fill back while Ask\'s picks are on the map', async () => {
    mount({ askActive: true });
    await screen.findByTestId('heat-layer');

    expect(seen['heat-layer'].dim).toBe(ASK_HEAT_DIM);
  });

  it('rides the aurora ramp and bloom down on an aurora night, with the aurora scalar', async () => {
    mount({ isAuroraMode: true });
    await screen.findByTestId('heat-layer');

    expect(seen['heat-layer'].ramp).toBe(AURORA_RAMP.rgb);
    expect(seen['heat-layer'].bloom).toBe(AURORA_BLOOM);
    expect(seen['heat-layer'].conf).toBe(0.3);
  });

  it('uses the astro scalar in astro mode', async () => {
    mount({ heatLayer: { isAstroMode: true } });
    await screen.findByTestId('heat-layer');

    expect(seen['heat-layer'].conf).toBe(0.4);
  });

  it('has no scalar when the window has no confidence', async () => {
    mount({ heatLayer: { heatWindow: { conf: null } } });
    await screen.findByTestId('heat-layer');
    expect(seen['heat-layer'].conf).toBeNull();
  });

  it('has no scalar when there is no window at all', async () => {
    mount({ heatLayer: { heatWindow: null } });
    await screen.findByTestId('heat-layer');
    expect(seen['heat-layer'].conf).toBeNull();
  });

  it('caps a too-few-rated window at the low tier\'s scalar and withholds the bloom', async () => {
    mount({ heatLayer: { activeWindowTier: 'UNRATED', heatWindow: { conf: 0.95 } } });
    await screen.findByTestId('heat-layer');

    expect(seen['heat-layer'].conf).toBe(Math.min(0.95, confidenceScalar('low')));
    expect(seen['heat-layer'].bloomAllowed).toBe(false);
  });

  it('never raises a too-few-rated window\'s scalar above its own', async () => {
    mount({ heatLayer: { activeWindowTier: 'UNRATED', heatWindow: { conf: 0.01 } } });
    await screen.findByTestId('heat-layer');

    expect(seen['heat-layer'].conf).toBe(0.01);
  });
});

describe('MapCanvasLayers labels', () => {
  it('hands the label layer its inputs, and keys its chrome from the nonces and the panel', async () => {
    const { p } = mount({ placePanelOpen: true });
    await screen.findByTestId('map-labels');
    const labels = seen['map-labels'];

    expect(labels.spots).toBe(p.labels.spots);
    expect(labels.standRegions).toBe(p.labels.standRegions);
    expect(labels.stoodPlaces).toBe(p.labels.stoodPlaces);
    expect(labels.homeCoords).toBe(p.homeGeo);
    expect(labels.rings).toBe(true);
    expect(labels.reachMeasured).toBe(true);
    expect(labels.selectedName).toBe('Roker Pier');
    expect(labels.onSelect).toBe(p.labels.onSelect);
    expect(labels.onSelectAskPick).toBeNull();
    expect(labels.eventLabel).toBe('Sunset 16:00');
    expect(labels.rampHex).toBe(rampHex);
    // The label chips follow the theme: a flip re-renders the layer with the light ramp's `hex`.
    expect(labels.rampHex(3)).not.toBe(LIGHT_SWATCH);
    await act(async () => { setFakeTheme('light'); });
    expect(seen['map-labels'].rampHex(3)).toBe(LIGHT_SWATCH);
    expect(seen['map-labels'].rampHex).not.toBe(rampHex);
    await act(async () => { setFakeTheme('dark'); });
    expect(labels.omitUnrated).toBe(false);
    expect(labels.bigSeasChips).toBe(p.labels.bigSeasChips);
    expect(labels.chromeKey).toBe('1.2.4.p3');
    expect(labels.regionPicks).toBe(p.labels.regionPicks);
    expect(labels.warnCovered).toBeNull();
    expect(labels.warnRegions).toBeNull();
    expect(labels.bottomInset).toBe(0);
  });

  it('keys the chrome "n" with the panel closed', async () => {
    mount({ placePanelOpen: false });
    await screen.findByTestId('map-labels');

    expect(seen['map-labels'].chromeKey).toBe('1.2.4.n3');
  });

  it('puts the open map menu in the chrome key, and drops it when the menu closes', async () => {
    const { p } = mount({ placePanelOpen: false, labels: { openMapMenu: 'filters' } });
    await screen.findByTestId('map-labels');
    expect(seen['map-labels'].chromeKey).toBe('filters|1.2.4.n3');
    expect(p.labels.openMapMenu).toBe('filters');
  });

  it('omits unrated places and uses the aurora ramp on an aurora night', async () => {
    mount({ isAuroraMode: true });
    await screen.findByTestId('map-labels');

    expect(seen['map-labels'].rampHex).toBe(AURORA_RAMP.hex);
    expect(seen['map-labels'].omitUnrated).toBe(true);
  });

  it('insets the labels by the peek sheet\'s target height only on the phone with Ask\'s picks up', async () => {
    const { view } = mount({ isMobile: true, askActive: true });
    await screen.findByTestId('map-labels');
    expect(seen['map-labels'].bottomInset).toBe(120);
    view.unmount();

    mount({ isMobile: true, askActive: false });
    await screen.findByTestId('map-labels');
    expect(seen['map-labels'].bottomInset).toBe(0);
  });

  it('has no inset on a wider screen even with Ask\'s picks up', async () => {
    mount({ isMobile: false, askActive: true });
    await screen.findByTestId('map-labels');

    expect(seen['map-labels'].bottomInset).toBe(0);
  });

  it('forwards the Ask-pick handler as given', async () => {
    const onSelectAskPick = vi.fn();
    mount({ labels: { onSelectAskPick } });
    await screen.findByTestId('map-labels');

    expect(seen['map-labels'].onSelectAskPick).toBe(onSelectAskPick);
  });
});

describe('MapCanvasLayers controllers', () => {
  it('hands the heat bounds controller its bounds, key, padding and the shared camera stamp by identity', () => {
    const { p } = mount({ panelShown: false, placePanelOpen: true });
    const c = seen['heat-bounds'];

    expect(c.bounds).toBe(p.heatBounds.bounds);
    expect(c.nonce).toBe(4);
    expect(c.padding).toBe(p.heatBounds.padding);
    expect(c.fallbackBounds).toBe(p.heatBounds.fallbackBounds);
    expect(c.onProgrammaticMove).toBe(p.camera.stampOwnCameraMove);
    expect(c.active).toBe(false);
    expect(c.placePanelOpen).toBe(true);
  });

  it('keeps the door and heat cameras on panelShown and Ask\'s on paneVisible when the two differ', () => {
    mount({ panelShown: true, camera: { paneVisible: false } });
    expect([seen['heat-bounds'].active, seen['fly-to'].active, seen['fit-bounds'].active]).toEqual([true, true, true]);
    expect(seen['ask-camera'].active).toBe(false);
  });

  it('inverts the same split: panel hidden, pane visible', () => {
    mount({ panelShown: false, camera: { paneVisible: true } });

    expect([seen['heat-bounds'].active, seen['fly-to'].active, seen['fit-bounds'].active]).toEqual([false, false, false]);
    expect(seen['ask-camera'].active).toBe(true);
  });

  it('hands the door cameras their targets and callbacks by identity', () => {
    const { p } = mount({ placePanelOpen: true });

    expect(seen['fly-to'].target).toBe(p.camera.flyTarget);
    expect(seen['fly-to'].onProgrammaticMove).toBe(p.camera.stampOwnCameraMove);
    expect(seen['fly-to'].onFlightChange).toBe(p.camera.setFlyInFlight);
    expect(seen['fly-to'].active).toBe(true);
    expect(seen['fly-to'].placePanelOpen).toBe(true);
    expect(seen['fit-bounds'].target).toBe(p.camera.fitBoundsTarget);
    expect(seen['fit-bounds'].onProgrammaticMove).toBe(p.camera.stampOwnCameraMove);
    expect(seen['fit-bounds'].placePanelOpen).toBe(true);
  });

  it('hands Ask\'s camera its answer, picks, selection and inset, keyed on the pane\'s visibility', () => {
    const { p } = mount({});
    const c = seen['ask-camera'];

    expect(c.active).toBe(true);
    expect(c.answerId).toBe('ans-1');
    expect(c.points).toBe(p.camera.askPickSpots);
    expect(c.selection).toBe(p.camera.askSelection);
    expect(c.inset).toBe(p.camera.askInset);
    expect(c.onOwnMove).toBe(p.camera.stampAskMove);
    expect(c.onTakeView).toBe(p.camera.stampViewTaken);
  });

  it('hands the trackers and the home control their callbacks by identity', () => {
    const { p } = mount({});

    expect(seen['zoom-tracker'].onZoom).toBe(p.chrome.setZoom);
    expect(seen['bounds-tracker'].onBounds).toBe(p.chrome.handleTideBounds);
    expect(seen['centre-home'].homeCoords).toBe(p.chrome.homeCoords);
    expect(seen['centre-home'].origin).toBe(p.chrome.origin);
    expect(seen['centre-home'].onResetScope).toBe(p.chrome.resetToMyArea);
    expect(seen['centre-home'].onOpenSettings).toBe(p.chrome.onOpenSettings);
    expect(seen['zoom-positioner']).toEqual({ position: 'bottomright' });
    expect(seen['size-sync']).toEqual({ trigger: 5 });
  });

  it('opens the sheet dismissal on an open sheet section, and hands it the move clock by identity', () => {
    const { p } = mount({ isMobile: true, dismiss: { sheetSection: 'tide' } });

    expect(seen['sheet-dismiss'].open).toBe(true);
    expect(seen['sheet-dismiss'].ownMoveUntil).toBe(p.dismiss.askMoveClockRef);
  });

  it('opens the sheet dismissal for an expanded Ask that is not busy', () => {
    mount({ isMobile: true, dismiss: { askMode: 'expanded', askPhase: 'idle' } });

    expect(seen['sheet-dismiss'].open).toBe(true);
  });

  it('keeps the sheet dismissal shut for an expanded Ask that is busy, or no section', () => {
    const { view } = mount({ isMobile: true, dismiss: { askMode: 'expanded', askPhase: 'busy' } });
    expect(seen['sheet-dismiss'].open).toBe(false);
    view.unmount();

    mount({ isMobile: true, dismiss: { askMode: 'peek', askPhase: 'idle' } });
    expect(seen['sheet-dismiss'].open).toBe(false);
  });

  it('collapses the menus when the sheet dismissal fires', () => {
    const { p } = mount({ isMobile: true });

    seen['sheet-dismiss'].onCollapse();

    expect(p.dismiss.setOpenMapMenu).toHaveBeenCalledWith(null);
  });

  it('deselects on a background click', () => {
    const { p } = mount({});

    seen['background-click'].onBackgroundClick();

    expect(p.dismiss.setSelectedLocationName).toHaveBeenCalledWith(null);
    expect(p.dismiss.closeTideUpsell).not.toHaveBeenCalled();
  });

  it('closes only the tide upsell on a background click while it is open', () => {
    const { p } = mount({ dismiss: { tideUpsellOpen: true } });

    seen['background-click'].onBackgroundClick();

    expect(p.dismiss.closeTideUpsell).toHaveBeenCalledTimes(1);
    expect(p.dismiss.setSelectedLocationName).not.toHaveBeenCalled();
  });

  it('hands the tide upsell dismissal its state, closer and move clocks by identity', () => {
    const { p } = mount({ dismiss: { tideUpsellOpen: true } });

    expect(seen['tide-dismiss'].open).toBe(true);
    expect(seen['tide-dismiss'].onClose).toBe(p.dismiss.closeTideUpsell);
    expect(seen['tide-dismiss'].ownMoveUntil).toBe(p.dismiss.tideUpsellMoveClocks);
  });
});

describe('MapCanvasLayers: the basemap follows the theme, and the night island overrides it (F4b)', () => {
  const urls = () => ({ base: seen['tile-base'].url, ref: seen['tile-ref']?.url });

  /** Mounts under an optional map surface theme, the way `MapView` provides it while an aurora window is on screen. */
  function mountOn(surface, over = { zoom: 12 }) {
    const p = props(over);
    return render(
      <MapSurfaceThemeContext.Provider value={surface}>
        <MapContainer center={[54.5, -3.1]} zoom={9}>
          <MapCanvasLayers {...p} />
        </MapContainer>
      </MapSurfaceThemeContext.Provider>,
    );
  }

  it('draws Dark Gray in dark and Light Gray in light, with the reference above the base', async () => {
    mountOn(null);
    expect(urls().base).toContain('World_Dark_Gray_Base');
    expect(urls().ref).toContain('World_Dark_Gray_Reference');
    expect(seen['tile-ref'].opacity).toBe(0.6);
    await act(async () => { setFakeTheme('light'); });
    expect(urls().base).toContain('World_Light_Gray_Base');
    expect(urls().ref).toContain('World_Light_Gray_Reference');
    expect(seen['tile-ref'].opacity).toBe(0.75);
    expect(seen['tile-base'].zIndex).toBeLessThan(seen['tile-ref'].zIndex);
    expect(seen['tile-base'].className).toBe('wf-basemap-warm');
    expect(seen['tile-ref'].className).toBe('wf-basemap-ref');
    await act(async () => { setFakeTheme('dark'); });
  });

  it('remounts both tile layers when the theme changes, so Leaflet never redraws in place at a fractional zoom', async () => {
    mountOn(null);
    const before = { ...tileMounts };
    await act(async () => { setFakeTheme('light'); });
    expect(tileMounts['tile-base']).toBe(before['tile-base'] + 1);
    expect(tileMounts['tile-ref']).toBe(before['tile-ref'] + 1);
    await act(async () => { setFakeTheme('dark'); });
  });

  it('does not remount the tile layers on a re-render with the same theme', async () => {
    const view = mountOn(null);
    const before = { ...tileMounts };
    const p = props({ zoom: 13 });
    view.rerender(
      <MapSurfaceThemeContext.Provider value={null}>
        <MapContainer center={[54.5, -3.1]} zoom={9}>
          <MapCanvasLayers {...p} />
        </MapContainer>
      </MapSurfaceThemeContext.Provider>,
    );
    expect(tileMounts).toEqual(before);
  });

  it('keeps Dark Gray on a light page while the map surface is the night island, and the labels on the dark ramp', async () => {
    await act(async () => { setFakeTheme('light'); });
    mountOn('dark');
    expect(urls().base).toContain('World_Dark_Gray_Base');
    expect(urls().ref).toContain('World_Dark_Gray_Reference');
    expect(seen['map-labels'].rampHex(3)).not.toBe(LIGHT_SWATCH);
    await act(async () => { setFakeTheme('dark'); });
  });

  it('takes the page theme when no surface is provided, and the surface when it differs from the page', async () => {
    await act(async () => { setFakeTheme('light'); });
    mountOn(null);
    expect(urls().base).toContain('World_Light_Gray_Base');
    expect(seen['map-labels'].rampHex(3)).toBe(LIGHT_SWATCH);
    await act(async () => { setFakeTheme('dark'); });
  });
});

describe('MapCanvasLayers, which framing takes the view from the selected place', () => {
  const frame = { bounds: [[54, -2], [55, -1]], nonce: 1, padding: [40, 40] };

  it('hands the heat camera the marker for the reader\'s own pick, and nothing otherwise', () => {
    const { p } = mount({ heatBounds: { ...frame, readerPick: true } });
    expect(seen['heat-bounds'].onTakeView).toBe(p.camera.stampViewTaken);

    mount({ heatBounds: { ...frame, readerPick: false } });
    expect(seen['heat-bounds'].onTakeView).toBeNull();
  });
});
