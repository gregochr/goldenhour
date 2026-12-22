import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import AppMain from '../components/app/AppMain.jsx';
import { consumeMapRoute } from '../utils/mapRoute.js';

/**
 * {@code <main>} (shell-app-split-plan.md, step A10): the shell is a stub that records its props, Ask's provider a
 * marked region, and the two pane builders record what they were asked for.
 */

const g = vi.hoisted(() => ({ shell: null, mapArgs: null, operationsArgs: null }));

vi.mock('../components/WindowFirstShell.jsx', () => ({
  default: (props) => {
    g.shell = props;
    return <div role="group" aria-label="Shell stub" />;
  },
}));
vi.mock('../context/AskContext.jsx', () => ({
  AskProvider: ({ children }) => <section aria-label="Ask stub">{children}</section>,
}));
vi.mock('../components/HealthStatusPill.jsx', () => ({
  default: function Pill() { return null; },
  HealthStatusDot: function Dot() { return null; },
  HealthStatusMenuLine: function Line() { return null; },
}));
vi.mock('../components/app/appPanes.jsx', () => ({
  buildMapPane: (args) => {
    g.mapArgs = args;
    return 'map pane';
  },
  buildOperationsPane: (args) => {
    g.operationsArgs = args;
    return 'operations pane';
  },
}));

const BAMBURGH = { id: 7, name: 'Bamburgh' };

const inputs = () => ({
  bridge: { setActiveScreen: vi.fn(), registerCloseDialogs: vi.fn(), registerOpenMap: vi.fn() },
  settings: {
    settingsOpen: false, openSettings: vi.fn(), openPostcodeSettings: vi.fn(), openHomeSettings: vi.fn(),
  },
  reader: {
    homeCoords: { lat: 54.6, lon: -3.13 },
    placesHintDue: true,
    dismissPlacesHint: vi.fn(),
    settlePlacesHint: vi.fn(),
  },
  forecasts: { loading: false, error: null },
  dateDomain: { visibleLocations: [BAMBURGH], allDates: ['2026-08-15'], hasForecastData: true, mapOffered: true },
  handoffs: {
    locationSheetHandoff: { name: 'Bamburgh' },
    setMapFindOpen: vi.fn(),
    openMapTabFromPlan: vi.fn(),
    openFindOnMap: vi.fn(),
  },
  bannerDoors: { operations: { isOpen: false, open: vi.fn(), close: vi.fn() } },
  lifted: {
    briefingScores: new Map(),
    seasonalFeatures: [],
    handleEvaluationScoresChange: vi.fn(),
    handleSeasonalFeaturesChange: vi.fn(),
  },
  session: { isAdmin: true, isDown: false, logout: vi.fn(), rewind: null },
  todaysLight: { sunrise: '05:30' },
  loadMapRoute: { date: '2026-08-15', eventType: 'SUNSET' },
});

/** The inputs with one group's fields changed. */
const having = (group, changes) => {
  const props = inputs();
  return { ...props, [group]: { ...props[group], ...changes } };
};

const mount = (props = inputs()) => {
  render(<AppMain {...props} />);
  return props;
};

beforeEach(() => {
  g.shell = null;
  g.mapArgs = null;
  g.operationsArgs = null;
});

afterEach(cleanup);

describe('AppMain', () => {
  it('puts the shell, inside Ask, in the main landmark', () => {
    mount();

    expect(screen.getByRole('main')).toContainElement(screen.getByRole('region', { name: 'Ask stub' }));
    expect(screen.getByRole('region', { name: 'Ask stub' }))
      .toContainElement(screen.getByRole('group', { name: 'Shell stub' }));
  });

  it('mounts no Ask provider under a rewind', () => {
    mount(having('session', { rewind: { to: '2026-08-01T12:00:00Z' } }));

    expect(screen.queryByRole('region', { name: 'Ask stub' })).toBeNull();
    expect(screen.getByRole('main')).toContainElement(screen.getByRole('group', { name: 'Shell stub' }));
  });

  it.each([
    ['placesHintDue', (p) => p.reader.placesHintDue],
    ['onDismissPlacesHint', (p) => p.reader.dismissPlacesHint],
    ['onSettlePlacesHint', (p) => p.reader.settlePlacesHint],
    ['homeCoords', (p) => p.reader.homeCoords],
    ['onScreenChange', (p) => p.bridge.setActiveScreen],
    ['registerOpenMap', (p) => p.bridge.registerOpenMap],
    ['registerCloseDialogs', (p) => p.bridge.registerCloseDialogs],
    ['onOpenSettings', (p) => p.settings.openSettings],
    ['settingsOpen', (p) => p.settings.settingsOpen],
    ['onSetPostcode', (p) => p.settings.openPostcodeSettings],
    ['onSignOut', (p) => p.session.logout],
    ['contentDisabled', (p) => p.session.isDown],
    ['loadMapRoute', (p) => p.loadMapRoute],
    ['onLoadMapRouteHandled', () => consumeMapRoute],
    ['light', (p) => p.todaysLight],
    ['onOpenMapTab', (p) => p.handoffs.openMapTabFromPlan],
    ['onFindOnMap', (p) => p.handoffs.openFindOnMap],
    ['onFindOpenChange', (p) => p.handoffs.setMapFindOpen],
    ['locationSheetHandoff', (p) => p.handoffs.locationSheetHandoff],
    ['locations', (p) => p.dateDomain.visibleLocations],
    ['forecastDates', (p) => p.dateDomain.allDates],
    ['onEvaluationScoresChange', (p) => p.lifted.handleEvaluationScoresChange],
    ['onSeasonalFeaturesChange', (p) => p.lifted.handleSeasonalFeaturesChange],
    ['onCloseOperations', (p) => p.bannerDoors.operations.close],
    ['operationsOpen', (p) => p.bannerDoors.operations.isOpen],
  ])('hands the shell its %s', (name, source) => {
    const props = mount();

    expect(g.shell[name]).toBe(source(props));
  });

  it.each([
    ['settingsOpen', having('settings', { settingsOpen: true })],
    ['contentDisabled', having('session', { isDown: true })],
    ['operationsOpen', having('bannerDoors', { operations: { isOpen: true, open: vi.fn(), close: vi.fn() } })],
  ])('tells the shell that only %s is on', (flag, props) => {
    mount(props);

    expect(['settingsOpen', 'contentDisabled', 'operationsOpen'].filter((name) => g.shell[name])).toEqual([flag]);
  });

  it('gives no forecast dates while the first fetch is out', () => {
    mount(having('forecasts', { loading: true }));

    expect(g.shell.forecastDates).toBeNull();
  });

  it('gives no forecast dates after a failure with nothing on screen', () => {
    const props = having('forecasts', { error: 'boom' });
    mount({ ...props, dateDomain: { ...props.dateDomain, visibleLocations: [] } });

    expect(g.shell.forecastDates).toBeNull();
  });

  it('keeps the forecast dates after a failure with places on screen', () => {
    const props = mount(having('forecasts', { error: 'boom' }));

    expect(g.shell.forecastDates).toBe(props.dateDomain.allDates);
  });

  it('keeps the forecast dates of a settled fetch with no places', () => {
    const props = mount(having('dateDomain', { visibleLocations: [] }));

    expect(g.shell.forecastDates).toBe(props.dateDomain.allDates);
  });

  it('withholds the map door with no forecast to map', () => {
    mount(having('dateDomain', { hasForecastData: false }));

    expect(g.shell.onOpenMapTab).toBeUndefined();
  });

  // An aurora alert offers the map with no forecast behind it.
  it('keeps Find\'s map picks when only an alert offers the map', () => {
    const props = mount(having('dateDomain', { hasForecastData: false }));

    expect(g.shell.onFindOnMap).toBe(props.handoffs.openFindOnMap);
  });

  it('builds the map pane when only an alert offers the map', () => {
    mount(having('dateDomain', { hasForecastData: false }));

    expect(g.shell.mapPane).toBe('map pane');
  });

  it('withholds Find\'s map picks when no map is offered', () => {
    mount(having('dateDomain', { hasForecastData: false, mapOffered: false }));

    expect(g.shell.onFindOnMap).toBeUndefined();
  });

  it('hands the shell no map pane when no map is offered', () => {
    mount(having('dateDomain', { hasForecastData: false, mapOffered: false }));

    expect(g.shell.mapPane).toBeNull();
    expect(g.mapArgs).toBeNull();
  });

  it('builds the map pane from the hook results', () => {
    const props = mount();

    expect(g.shell.mapPane).toBe('map pane');
    expect(g.mapArgs).toEqual({
      dateDomain: props.dateDomain,
      handoffs: props.handoffs,
      forecasts: props.forecasts,
      reader: props.reader,
      briefingScores: props.lifted.briefingScores,
      seasonalFeatures: props.lifted.seasonalFeatures,
      onOpenSettings: props.settings.openHomeSettings,
    });
  });

  it('hands an admin the Operations pane', () => {
    const props = mount();

    expect(g.shell.operationsPane).toBe('operations pane');
    expect(g.operationsArgs).toEqual({ forecasts: props.forecasts });
  });

  it('opens Operations with no argument from an admin\'s shell', () => {
    const props = mount();
    g.shell.onOpenOperations('an event');

    expect(props.bannerDoors.operations.open.mock.calls).toEqual([[]]);
  });

  it.each([
    ['healthPill', 'Pill'],
    ['healthDot', 'Dot'],
    ['healthStatusLine', 'Line'],
  ])('hands an admin the %s', (name, component) => {
    mount();

    expect(g.shell[name].type.name).toBe(component);
  });

  it.each(['healthPill', 'healthDot', 'healthStatusLine', 'operationsPane'])('gives a reader a null %s', (name) => {
    mount(having('session', { isAdmin: false }));

    expect(g.shell[name]).toBeNull();
  });

  it('gives a reader no Operations opener', () => {
    mount(having('session', { isAdmin: false }));

    expect(g.shell.onOpenOperations).toBeUndefined();
  });
});
