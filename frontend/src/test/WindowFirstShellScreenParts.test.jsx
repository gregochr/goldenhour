import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, screen,
} from '@testing-library/react';
import { matrixCtx, renderAskShell, TODAY } from './askShellHarness.jsx';
import { resetViewport } from './askViewport.js';
import { getAskSettings, getReady } from '../api/askApi.js';
import { readyResponse, settings, WHITBY } from './askFixtures.js';

/**
 * What the screen's This week and Your places are handed that only the shell can get wrong. Pinned before their JSX
 * moves (shell-app-split-plan.md F7).
 */
const seen = vi.hoisted(() => ({ strip: null, places: null, area: null }));
const warm = vi.hoisted(() => vi.fn());
const guide = vi.hoisted(() => ({ modal: false }));
vi.mock('../components/WindowFirstHeatStrip.jsx', () => ({
  default: (props) => { seen.strip = props; return <div data-testid="strip-stub" />; },
}));
vi.mock('../components/YourPlacesRow.jsx', () => ({
  default: (props) => { seen.places = props; return <button type="button" data-testid="area-chip">North</button>; },
}));
vi.mock('../components/AreaSheet.jsx', () => ({
  default: (props) => { seen.area = props; return <div data-testid="area-stub" />; },
}));
vi.mock('../components/shell/shellChunks.js', async (original) => ({
  ...await original(), warmStackedChunks: warm,
}));
vi.mock('../context/GuideContext.jsx', async (original) => {
  const actual = await original();
  const Real = actual.useGuide;
  return { ...actual, useGuide: () => ({ ...Real(), guideModal: guide.modal }) };
});
vi.mock('../api/almanacApi.js', () => ({
  ALMANAC_DAYS: 90,
  getAlmanac: vi.fn().mockResolvedValue({
    builtFor: '2026-10-05', bands: null, counts: null, conditions: [], entries: [],
  }),
}));
vi.mock('../api/askApi.js', async (original) => ({
  ...await original(), getReady: vi.fn(), ask: vi.fn(), getAskSettings: vi.fn(),
}));

const PANE = <div data-testid="map-pane-stub" />;
const DOORS = { mapPane: PANE, onOpenMapTab: vi.fn() };

async function renderShell(props = DOORS, ctx = {}) {
  renderAskShell({ width: 1280, ctx: { ...matrixCtx(), ...ctx }, props });
  await screen.findByTestId('strip-stub');
}

beforeEach(() => {
  seen.strip = null;
  seen.places = null;
  seen.area = null;
  guide.modal = false;
  warm.mockClear();
  getReady.mockResolvedValue(readyResponse());
  getAskSettings.mockResolvedValue(settings());
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetViewport();
});

describe('This week', () => {
  it('is a section the skip link and Further ahead can find, named by its heading', async () => {
    await renderShell();

    const section = screen.getByTestId('this-week');

    expect(section).toHaveAttribute('id', 'wf-this-week');
    expect(section).toHaveClass('wf-sec', 'wf-this-week');
    expect(section).toHaveAccessibleName('This week');
  });

  it('hands the strip the forecast dates only where there is a map to open', async () => {
    await renderShell({ ...DOORS, forecastDates: [TODAY] });
    expect(seen.strip.forecastDates).toStrictEqual([TODAY]);
    cleanup();

    await renderShell({ forecastDates: [TODAY], onShowOnMap: undefined });
    expect(seen.strip.forecastDates).toStrictEqual([]);
  });

  it("opens Find on a region's name", async () => {
    await renderShell();

    await act(async () => { seen.strip.onSearchRegion('Teesdale'); });

    expect(await screen.findByTestId('plan-search-input')).toHaveValue('Teesdale');
  });

  it('refuses that while the guide is up as a dialog', async () => {
    guide.modal = true;
    await renderShell();

    await act(async () => { seen.strip.onSearchRegion('Teesdale'); });

    expect(screen.queryByTestId('plan-search-input')).toBeNull();
  });

  it('refuses that with a sheet stacked over the screen', async () => {
    await renderShell();
    await act(async () => { seen.places.onOpenArea({ id: 1, name: 'North' }, screen.getByTestId('area-chip')); });

    await act(async () => { seen.strip.onSearchRegion('Teesdale'); });

    expect(screen.queryByTestId('plan-search-input')).toBeNull();
  });
});

describe('Your places', () => {
  it.each([
    ['a map tab and a pane', DOORS, true],
    ['a pane and no map tab', { mapPane: PANE }, false],
    ['a map tab and no pane', { onOpenMapTab: vi.fn() }, false],
  ])('makes its chips doors with %s: %#', async (_, props, door) => {
    await renderShell(props);

    expect(typeof seen.places.onOpenWindow === 'function').toBe(door);
    expect(typeof seen.places.onOpenPlace === 'function').toBe(door);
  });

  it('warms the sheet and opens it for an area chip', async () => {
    await renderShell();

    await act(async () => { seen.places.onOpenArea({ id: 1, name: 'North' }, screen.getByTestId('area-chip')); });

    expect(warm).toHaveBeenCalledTimes(1);
    await screen.findByTestId('area-stub');
    expect(seen.area.area).toStrictEqual({ id: 1, name: 'North' });
  });

  it('gets focus back on the chip after a place opened from its area', async () => {
    await renderShell();
    const chip = screen.getByTestId('area-chip');
    await act(async () => { seen.places.onOpenArea({ id: 1, name: 'North' }, chip); });

    await screen.findByTestId('area-stub');

    await act(async () => { seen.area.onOpenSpot({ id: WHITBY, name: 'Whitby', lat: 54.49, lng: -0.61 }); });
    await act(async () => {
      fireEvent.pointerDown(screen.getByTestId('map-screen-scrim'));
      fireEvent.click(screen.getByTestId('map-screen-scrim'));
    });

    await vi.waitFor(() => expect(chip).toHaveFocus());
  });
});

describe('what the shell hands down', () => {
  const AWAY = { id: 9, name: 'Lakes', baseName: 'Keswick' };
  const HOME = new Map([[WHITBY, { locationId: WHITBY, driveMinutes: 20 }]]);
  const FROM_BASE = new Map([[WHITBY, { locationId: WHITBY, driveMinutes: 80 }]]);
  const grounds = () => ({
    heatPointSets: new Map([['point', []]]),
    heatUnratedSets: new Map([['unrated', []]]),
    heatGroundSets: new Map([['ground', []]]),
    reachById: HOME,
    effectiveReachById: FROM_BASE,
    allowedLocationIds: [WHITBY],
    origin: AWAY,
  });

  it('gives the strip its grounds, its origin and the way to a watched place', async () => {
    const ctx = grounds();
    await renderShell(DOORS, ctx);

    expect(seen.strip.pointSets).toBe(ctx.heatPointSets);
    expect(seen.strip.unratedSets).toBe(ctx.heatUnratedSets);
    expect(seen.strip.groundSets).toBe(ctx.heatGroundSets);
    expect(seen.strip.origin).toBe(AWAY);
    expect(seen.strip.onOpenWatched).toBe(seen.places.onOpenWindow);
  });

  it('tells the strip which window the week bar calls best', async () => {
    const [first] = matrixCtx().heatStripCards;
    await renderShell(DOORS, { heatStripCards: [{ ...first, pickKind: 'best', pickRegion: 'North York Moors' }] });

    expect(seen.strip.bestWindow).toStrictEqual({ date: TODAY, eventType: 'SUNSET' });
  });

  it("opens the map view from the strip's own map door", async () => {
    await renderShell();

    await act(async () => { seen.strip.onShowOnMap({ date: TODAY, eventType: 'SUNSET' }); });

    expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
  });

  it('gives Your places the reach from where the reader stands, their sub-regions and the hint', async () => {
    const onDismissPlacesHint = vi.fn();
    const onSettlePlacesHint = vi.fn();
    const ctx = grounds();
    await renderShell({ ...DOORS, placesHintDue: true, onDismissPlacesHint, onSettlePlacesHint }, ctx);

    expect(seen.places.reachById).toBe(FROM_BASE);
    expect(seen.places.allowedLocationIds).toBe(ctx.allowedLocationIds);
    expect(seen.places.hintDue).toBe(true);
    expect(seen.places.onDismissHint).toBe(onDismissPlacesHint);
    expect(seen.places.onSettleHint).toBe(onSettlePlacesHint);
  });
});
