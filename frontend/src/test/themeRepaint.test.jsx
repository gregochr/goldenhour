import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, render, renderHook, screen } from '@testing-library/react';

vi.mock('../hooks/useTheme.js', async () => (await import('./themeFakes.js')).fakeUseThemeModule());
vi.mock('../utils/palette.js', async (importOriginal) => (await import('./themeFakes.js')).fakePaletteModule(await importOriginal()));
vi.mock('../utils/scoreRamp.js', async (importOriginal) => (await import('./themeFakes.js')).fakeRampModule(await importOriginal()));
vi.mock('../utils/heatField.js', async (importOriginal) => ({
  ...(await importOriginal()), load: vi.fn(), drawGeo: vi.fn(),
}));
vi.mock('react-leaflet', () => ({
  Polygon: () => null,
  Polyline: ({ pathOptions, 'data-testid': tid }) => (
    <div data-testid={tid === 'aurora-viewline-casing' ? 'viewline-casing' : 'viewline-polyline'} data-color={pathOptions?.color} />
  ),
  Tooltip: () => null,
}));
vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

import { LIGHT_INK_BLOOM, LIGHT_SWATCH, LIGHT_VALUES, themeState } from './themeFakes.js';
import { BANNER_PALETTE, paletteFor } from '../utils/palette.js';
import { rampFor } from '../utils/scoreRamp.js';
import { drawGeo, load } from '../utils/heatField.js';
import ScoreBar from '../components/ScoreBar.jsx';
import MapLegendPanel from '../components/map/MapLegendPanel.jsx';
import FiltersPopover from '../components/map/FiltersPopover.jsx';
import MastheadLight from '../components/shared/MastheadLight.jsx';
import MastheadTickLine from '../components/MastheadTickLine.jsx';
import AuroraViewlineOverlay from '../components/AuroraViewlineOverlay.jsx';
import AuroraFieldThumb from '../components/AuroraFieldThumb.jsx';
import { useHeatThumbFrames } from '../hooks/useHeatThumbFrames.js';
import { spotBadgeStyle } from '../utils/windowFirstSpots.js';
import { bestDotHex } from '../components/map/mapPeekSheetModel.js';

/**
 * Fell F4a: each paint site calls `useTheme()` and keeps the theme's palette and ramp in its render or effect
 * dependencies, so a theme change repaints it with no prop chain. The real objects are identical in both themes until
 * F4b (the lock), so these tests run a two-theme world (`themeFakes.js`): flip the mocked theme, rerender, and the
 * painter must show the light objects' values.
 */
const dark = paletteFor('dark');

beforeEach(() => { themeState.theme = 'dark'; });
afterEach(() => { themeState.theme = 'dark'; });

/** Flips to light and reruns the same element. */
function flipToLight(view, element) {
  themeState.theme = 'light';
  // A fresh element: React skips a rerender whose element is the identical object.
  view.rerender(React.cloneElement(element));
}

describe('the DOM ramp users repaint on a theme change', () => {
  it('ScoreBar fills with the new ramp', () => {
    const el = <ScoreBar label="Fiery" score={80} metric="fiery" testId="bar" />;
    const view = render(el);
    expect(view.container.innerHTML).not.toContain('rgb(17, 34, 51)');
    flipToLight(view, el);
    expect(view.container.innerHTML).toContain('rgb(17, 34, 51)');
  });

  it('MapLegendPanel paints its bar from the new ramp', () => {
    const props = {
      open: true, onOpenChange: vi.fn(), handoverFraction: 0, ringsEnabled: false, onToggleRings: vi.fn(),
    };
    const el = <MapLegendPanel {...props} />;
    const view = render(el);
    const before = screen.getByTestId('wf-legend-ramp').style.background;
    flipToLight(view, el);
    const after = screen.getByTestId('wf-legend-ramp').style.background;
    expect(after).not.toBe(before);
    expect(after).toContain('rgb(17, 34, 51)');
  });

  it('FiltersPopover dots the star filter from the new ramp', () => {
    const props = {
      open: true,
      onOpenChange: vi.fn(),
      minStars: 3,
      onSelectMinStars: vi.fn(),
      activeTypeFilters: new Set(),
      onToggleType: vi.fn(),
      subjectChips: [],
      seasonalFeatures: [],
      role: 'PRO_USER',
      driveTimeFilter: 0,
      onSelectDriveTime: vi.fn(),
      darkSkyFilter: false,
      onToggleDarkSky: vi.fn(),
      hasHome: true,
      activeCount: 0,
      filteredCount: 4,
      scopeCount: 4,
      onClearAll: vi.fn(),
    };
    const el = <FiltersPopover {...props} />;
    const view = render(el);
    const dots = () => [...view.container.querySelectorAll('.wf-filters-dot')].map((d) => d.style.backgroundColor);
    const before = dots();
    expect(before.length).toBeGreaterThan(0);
    flipToLight(view, el);
    expect(dots()).toEqual(before.map(() => 'rgb(17, 34, 51)'));
  });
});

describe('the DOM palette users repaint on a theme change', () => {
  it('MastheadLight takes the new dim rule', () => {
    const el = <MastheadLight light={undefined} />;
    const view = render(el);
    const rule = () => screen.getByTestId('masthead-light-rule').style.background;
    const before = rule();
    flipToLight(view, el);
    expect(rule()).not.toBe(before);
    expect(rule()).toContain('rgba(1, 2, 3, 0.5)');
  });

  it('MastheadTickLine paints the golden clock times with the new amber', () => {
    const light = {
      blueMorning: '05:00', goldenMorning: '06:00', goldenEvening: '19:00', blueEvening: '20:00', stops: [],
    };
    const element = (
      <MastheadTickLine light={light} homeName="Home" originName={null} onOpenOrigin={vi.fn()} onOpenSettings={vi.fn()} />
    );
    const view = render(element);
    const gold = () => view.container.querySelector('[data-testid="masthead-light-golden"]')?.style.color;
    expect(gold()).toBe('rgb(224, 165, 66)');
    flipToLight(view, element);
    expect(gold()).toBe('rgb(7, 8, 9)');
  });

  it('AuroraViewlineOverlay strokes the live line with the new colour', () => {
    const viewline = {
      points: [{ longitude: -5, latitude: 54 }, { longitude: 2, latitude: 56 }],
      summary: 'x', southernmostLatitude: 54, forecastTime: '2026-04-01T22:00:00Z', active: true, isForecast: false,
      kp: null, asOf: '2026-04-01T21:55:00Z',
    };
    const el = <AuroraViewlineOverlay viewline={viewline} />;
    const view = render(el);
    expect(screen.getByTestId('viewline-polyline')).toHaveAttribute('data-color', dark.viewlineLive);
    flipToLight(view, el);
    expect(screen.getByTestId('viewline-polyline')).toHaveAttribute('data-color', LIGHT_VALUES.viewlineLive);
  });
});

describe('the helpers that take a ramp as a parameter follow the one they are given', () => {
  it('spotBadgeStyle and bestDotHex use the ramp they are handed', () => {
    expect(spotBadgeStyle(3, rampFor('light')).background).toBe(LIGHT_SWATCH);
    expect(spotBadgeStyle(3, rampFor('dark')).background).toBe('#6F7276');
    expect(bestDotHex({ kind: 'astro', bestRating: 3 }, rampFor('light'))).toBe(LIGHT_SWATCH);
  });
});

describe('the canvas painters repaint on a theme change', () => {
  let originalGetContext;
  beforeEach(() => {
    drawGeo.mockReset().mockReturnValue(() => [0, 0]);
    load.mockReset().mockResolvedValue({ type: 'FeatureCollection', features: [] });
    originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = () => ({
      save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, setLineDash() {},
    });
  });
  afterEach(() => { HTMLCanvasElement.prototype.getContext = originalGetContext; });

  it('AuroraFieldThumb does NOT follow the theme: the banner is a dark island in both', async () => {
    const spots = [{ id: 1, lat: 55, lng: -2, rid: 'A', stars: 4 }];
    const fit = { type: 'MultiPoint', coordinates: [[-3, 54], [-1, 56]] };
    const el = <AuroraFieldThumb spots={spots} fit={fit} />;
    let view;
    await act(async () => { view = render(el); });
    expect(drawGeo).toHaveBeenCalledTimes(1);
    expect(drawGeo.mock.calls[0][5].palette).toBe(BANNER_PALETTE);
    themeState.theme = 'light';
    await act(async () => { view.rerender(React.cloneElement(el)); });
    expect(drawGeo).toHaveBeenCalledTimes(1);
    expect(drawGeo.mock.calls[0][5].palette).not.toBe(paletteFor('light'));
  });

  it('useHeatThumbFrames makes a new paint, drawing with the new palette and ramp, and no bloom in light', () => {
    const card = { key: 'k', date: '2026-12-05', verdict: 'GO', confidence: 'high' };
    const inputs = {
      cards: [card],
      pointSets: new Map([['k', [{ id: 1 }]]]),
      stoodSets: new Map(),
      fieldReachById: new Map(),
      plateHatched: () => false,
      unratedFor: () => null,
      fitTo: { fit: true },
      todayStr: '2026-12-05',
      frameAspect: 0.8,
      framed: [],
      scopeNames: [],
      origin: null,
      homeCoords: null,
      shaped: false,
      groundSets: null,
      matrix: { days: [{ date: '2026-12-05', am: card, pm: null }] },
      quietDates: new Set(),
      quietOpen: new Set(),
    };
    const { result, rerender } = renderHook(() => useHeatThumbFrames(inputs));
    const darkPaint = result.current.paint;
    const canvas = { parentElement: { clientWidth: 100, closest: () => null } };
    act(() => { result.current.paint({ width: 100, canvases: new Map([['k', canvas]]) }); });
    expect(drawGeo.mock.calls.at(-1)[5]).toMatchObject({ palette: dark, ramp: rampFor('dark').rgb, bloom: 1 });

    themeState.theme = 'light';
    rerender();
    expect(result.current.paint).not.toBe(darkPaint);
    act(() => { result.current.paint({ width: 100, canvases: new Map([['k', canvas]]) }); });
    const opts = drawGeo.mock.calls.at(-1)[5];
    expect(opts.palette).toBe(paletteFor('light'));
    expect(opts.ramp).toBe(rampFor('light').rgb);
    expect(opts).toMatchObject({ bloom: 1, bloomRGB: LIGHT_INK_BLOOM, bloomComposite: 'multiply', bloomA: 77 });
  });
});
