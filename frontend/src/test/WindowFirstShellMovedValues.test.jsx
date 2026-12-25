import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, screen,
} from '@testing-library/react';
import { renderAskShell } from './askShellHarness.jsx';
import { resetViewport } from './askViewport.js';
import { openMapView, pressMenuRow } from './shellMapDoor.js';
import { useMapScreen } from '../context/MapScreenContext.jsx';
import useDockColumn from '../hooks/useDockColumn.js';
import useDockEdge from '../hooks/useDockEdge.js';
import useShellBackLayers from '../hooks/useShellBackLayers.js';
import { getAskSettings, getReady } from '../api/askApi.js';
import { readyResponse, settings } from './askFixtures.js';

/** Things the shell must keep doing that only its own call sites show. Pinned before F7c moves them. */
const openGuide = vi.hoisted(() => vi.fn());
const guideState = vi.hoisted(() => ({}));
vi.mock('../context/GuideContext.jsx', async (original) => {
  const actual = await original();
  const Real = actual.useGuide;
  return { ...actual, useGuide: () => ({ ...Real(), openGuide, ...guideState }) };
});
vi.mock('../hooks/useDockEdge.js', () => ({ default: vi.fn(() => 0) }));
vi.mock('../hooks/useDockColumn.js', async (original) => ({ default: vi.fn((await original()).default) }));
vi.mock('../hooks/useShellBackLayers.js', () => ({ default: vi.fn() }));
vi.mock('../api/almanacApi.js', () => ({
  ALMANAC_DAYS: 90,
  getAlmanac: vi.fn().mockResolvedValue({
    builtFor: '2026-10-05', bands: null, counts: null, conditions: [], entries: [],
  }),
}));
vi.mock('../api/askApi.js', async (original) => ({
  ...await original(), getReady: vi.fn(), ask: vi.fn(), getAskSettings: vi.fn(),
}));

const ROUTE = { date: '2026-10-05', eventType: 'SUNSET', locationId: 4 };

/** A pane that reports the same route, in a new object each press. */
function RoutingPane() {
  const mapScreen = useMapScreen();
  return (
    <button type="button" data-testid="route" onClick={() => mapScreen.publishRoute({ ...ROUTE })}>route</button>
  );
}

const latestRoute = () => vi.mocked(useShellBackLayers).mock.lastCall[0].mapRoute;

beforeEach(() => {
  vi.mocked(useDockEdge).mockClear();
  openGuide.mockClear();
  delete guideState.open;
  delete guideState.presentation;
  getReady.mockResolvedValue(readyResponse());
  getAskSettings.mockResolvedValue(settings());
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetViewport();
});

describe('what the shell does with the map view\'s values', () => {
  it('keeps one route object while the pane reports the same route', async () => {
    renderAskShell({ width: 1280, props: { mapPane: <RoutingPane />, onOpenMapTab: vi.fn() } });
    await act(async () => { openMapView(); });
    await act(async () => { fireEvent.click(screen.getByTestId('route')); });
    const first = latestRoute();
    expect(first).toStrictEqual(ROUTE);

    await act(async () => { fireEvent.click(screen.getByTestId('route')); });

    expect(latestRoute()).toBe(first);
  });

  it('does not measure the dock edge while the map view is closed', { timeout: 30000 }, async () => {
    renderAskShell({ width: 1280, props: { mapPane: <RoutingPane />, onOpenMapTab: vi.fn() } });
    const field = await screen.findByTestId('ask-field', {}, { timeout: 20000 });
    await act(async () => { fireEvent.click(field); });

    expect(screen.getByTestId('window-first-shell')).toHaveClass('wf-shell--docked');
    expect(vi.mocked(useDockEdge).mock.lastCall[1]).toBe(false);
  });

  it("names the menu's button as where the guide gives focus back", async () => {
    renderAskShell({ width: 1280 });

    pressMenuRow('masthead-menu-guide');

    expect(openGuide).toHaveBeenCalledTimes(1);
    expect(openGuide.mock.calls[0][2].returnFocus()).toBe(screen.getByTestId('masthead-menu-button'));
  });

  it('gives a docked guide no column on the render Operations arrives, before the provider closes it', async () => {
    Object.assign(guideState, { open: true, presentation: 'docked' });
    const { rerenderShell } = renderAskShell({ width: 1280, props: { operationsPane: <div>ops</div> } });
    await act(async () => {});
    expect(vi.mocked(useDockColumn).mock.lastCall[0].guideDockShown).toBe(true);
    vi.mocked(useDockColumn).mockClear();

    await act(async () => { rerenderShell({ operationsOpen: true }); });

    const shown = vi.mocked(useDockColumn).mock.calls.map(([input]) => input.guideDockShown);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown).not.toContain(true);
  });
});
