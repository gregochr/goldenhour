/**
 * A place forecast for one light only (one-light-places-plan.md): the server builds no slot for the other light, so the
 * card says which light it has and the map keeps it as a quiet label, last in line for space.
 *
 * <p>What breaks if these fail: a reader is promised a score that never comes, or a place vanishes from the map with no
 * explanation, or it takes a rated place's room and counts.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, render, renderHook, screen,
} from '@testing-library/react';
import { oneLightWord } from '../utils/locationTypes.js';
import { useMapPlacePools } from '../hooks/useMapPlacePools.js';
import { useMapTideCues } from '../hooks/useMapTide.js';
import { buildSpot } from '../utils/mapViewModel.js';
import {
  ONE_LIGHT_LABEL_MIN_ZOOM, chipBudget, chipCandidates, fallbackChipSpots,
} from '../utils/mapLabels.js';
import { coastalInView, stripModel } from '../utils/mapTideFit.js';
import { buildLabelFrame, placeChipModel, tipRatingLine } from '../utils/mapLabelLayout.js';
import { placeBadgesAlone } from '../utils/mapLabelPlacement.js';
import { buildRegionGlossIndex } from '../utils/mapCallout.js';
import { buildScoreIndex } from '../utils/locationSheet.js';
import MapPlacePanel from '../components/map/MapPlacePanel.jsx';
import MapLegendPanel from '../components/map/MapLegendPanel.jsx';
import MapLabels from './mapLabelsHost.jsx';
import {
  chips, mapHolder, renderLabels, setupLabelHarness,
} from './mapLabelsKit.js';
import {
  LOCATION, SUNSET_EVENT, TODAY, makeMap, scoreRow,
} from './placePanelKit.jsx';

let currentMap = null;
vi.mock('../api/forecastApi.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getForecastDetail: vi.fn().mockResolvedValue({ solarEventTime: '2026-06-15T21:10:00' }),
}));
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));
vi.mock('leaflet', async () => (await import('./mapLabelsKit.js')).leafletMock());

const place = (name, over = {}) => ({
  id: name, name, lat: 55, lon: -2, regionName: 'North East', locationType: ['LANDSCAPE'], ...over,
});
const RIGG = place('Steel Rigg', { solarEventType: ['SUNRISE'] });

describe('oneLightWord', () => {
  it.each([
    ['sunrise only at sunset', ['SUNRISE'], 'SUNSET', 'Sunrise only'],
    ['sunset only at sunrise', ['SUNSET'], 'SUNRISE', 'Sunset only'],
    ['sunrise only at sunrise', ['SUNRISE'], 'SUNRISE', null],
    ['both lights', ['SUNRISE', 'SUNSET'], 'SUNSET', null],
    ['all day', ['ALLDAY'], 'SUNSET', null],
    ['no setting', [], 'SUNSET', null],
    ['absent setting', undefined, 'SUNSET', null],
    ['a bare string', 'SUNRISE', 'SUNSET', 'Sunrise only'],
    ['an astro night', ['SUNRISE'], 'ASTRO', null],
    ['an aurora night', ['SUNRISE'], 'AURORA', null],
    ['high water', ['SUNRISE'], 'HIGH_WATER', null],
  ])('answers for %s', (_, solarEventType, eventType, word) => {
    expect(oneLightWord({ solarEventType, locationType: ['LANDSCAPE'] }, eventType)).toBe(word);
  });

  it('leaves a wildlife-only hide alone', () => {
    expect(oneLightWord({ solarEventType: ['SUNRISE'], locationType: ['WILDLIFE'] }, 'SUNSET')).toBeNull();
  });
});

describe('the map pool', () => {
  const rated = place('Rated');
  const run = (over = {}) => renderHook(() => useMapPlacePools({
    activeTypeFilters: new Set(),
    locations: [rated, RIGG],
    eventType: 'SUNSET',
    isRuledOutLocation: () => false,
    ruledOutLocations: [],
    getRatingForLocation: (loc) => (loc.name === 'Rated' ? 4 : null),
    getTideOnLightForLocation: () => null,
    focusLensNames: null,
    activeStates: null,
    anySolarRowServed: true,
    solarWindowOnScreen: () => true,
    showUnrated: false,
    minStars: 3,
    passesDrive: () => true,
    darkSkyFilter: false,
    isAstroMode: false,
    isAuroraMode: false,
    selectedLocationName: null,
    heatOffered: false,
    heatArea: false,
    heat: null,
    heatWindow: null,
    ...over,
  })).result.current;
  const names = (r) => r.visibleLocations.map((l) => l.name);

  it.each([1, 3])('draws it at a floor of %s', (minStars) => {
    expect(names(run({ minStars }))).toEqual(['Rated', 'Steel Rigg']);
  });

  it('hides it under Worth it, and counts it neither as hidden Poor nor as unknown', () => {
    const r = run({ minStars: 4 });
    expect(names(r)).toEqual(['Rated']);
    expect([r.hiddenPoorCount, r.hasUnrated]).toEqual([0, false]);
  });

  it('draws it beside a window that has only ruled-out places', () => {
    const r = run({ minStars: 1, getRatingForLocation: () => null, isRuledOutLocation: (l) => l.name === 'Rated' });
    expect(names(r)).toEqual(['Rated', 'Steel Rigg']);
  });

  it('never draws it as the only label, and the "unknown" toggle changes nothing either way', () => {
    const none = { getRatingForLocation: () => null };
    expect(names(run(none))).toEqual([]);
    expect(names(run({ ...none, showUnrated: true }))).toEqual(['Rated']);
    expect(names(run({ minStars: 4, showUnrated: true }))).toEqual(['Rated']);
    expect(names(run({ showUnrated: true }))).toEqual(['Rated', 'Steel Rigg']);
  });

  it('counts it as drawn but not rated', () => {
    const r = run();
    expect([r.scopedOwnCount, r.scopedRatedCount]).toEqual([2, 1]);
  });

  it('still draws a place a door named, with nothing rated and under Worth it', () => {
    const r = run({ minStars: 4, getRatingForLocation: () => null, focusLensNames: new Set(['Steel Rigg']) });
    expect(names(r)).toEqual(['Steel Rigg']);
  });
});

describe('buildSpot', () => {
  const spot = (over = {}) => buildSpot({
    loc: RIGG, tide: null, rating: null, ruledOut: false, eventType: 'SUNSET', ...over,
  });

  it('carries the word only with nothing rated or ruled out', () => {
    expect(spot().oneLight).toBe('Sunrise only');
    expect(spot({ rating: 2 }).oneLight).toBeNull();
    expect(spot({ ruledOut: true }).oneLight).toBeNull();
    expect(spot({ eventType: 'SUNRISE' }).oneLight).toBeNull();
  });

  it('says whether a door named the place', () => {
    expect(spot().doorNamed).toBe(false);
    expect(spot({ focusLensNames: new Set(['Elsewhere']) }).doorNamed).toBe(false);
    expect(spot({ focusLensNames: new Set(['Steel Rigg']) }).doorNamed).toBe(true);
  });
});

describe('the label', () => {
  const spot = (over = {}) => ({
    name: 'Steel Rigg', rid: 'North East', rating: null, oneLight: 'Sunrise only', ...over,
  });
  const name = (s) => placeChipModel({
    spot: s, selectedName: null, askActive: false, warnCovered: null, bookmarked: false,
  }).ariaLabel;

  it('says which light in its accessible name and tooltip', () => {
    expect(name(spot())).toBe('Steel Rigg, sunrise only');
    expect(tipRatingLine(spot(), 'Sunset')).toBe('Sunset · Sunrise only');
  });

  it('says outside the sub-regions first', () => {
    expect(name(spot({ gated: true }))).toBe('Steel Rigg, outside your sub-regions');
    expect(tipRatingLine(spot({ gated: true }), 'Sunset')).toBe('Sunset · Outside your sub-regions');
  });
});

describe('chipCandidates', () => {
  const rated = (n, rid = 'North East') => Array.from({ length: n }, (_, i) => ({ name: `R${i}`, rid, rating: 3 }));
  const one = (over = {}) => ({
    name: 'One', rid: 'Alone', rating: null, oneLight: 'Sunrise only', ...over,
  });
  const names = (spots, zoom = 11, extra = {}) => chipCandidates({ spots, zoom, ...extra }).map((s) => s.name);

  it('gives a rated neighbour its space: the one-light spot gets no region, topic or warning place', () => {
    const budget = chipBudget(11);
    for (const over of [{}, { topicMarks: [{}] }, { warnIn: true }]) {
      expect(names([one(over), ...rated(budget + 2)])).not.toContain('One');
    }
  });

  it('follows the rest, a marked or warned one too, while the budget has room', () => {
    for (const over of [{}, { topicMarks: [{}] }, { warnIn: true }]) {
      expect(names([one(over), ...rated(2)])).toEqual(['R0', 'R1', 'One']);
    }
  });

  it('takes only what is left of the budget', () => {
    const many = Array.from({ length: 4 }, (_, i) => one({ name: `O${i}` }));
    expect(names([...many, ...rated(chipBudget(11) - 2)])).toHaveLength(chipBudget(11));
  });

  it('offers none that is out of view, and keeps the selection and an Ask pick first', () => {
    const spots = [one(), ...rated(chipBudget(11) + 2)];
    expect(names([one(), ...rated(1)], 11, { inViewNames: new Set(['R0']) })).toEqual(['R0']);
    expect(names(spots, 11, { selectedName: 'One' })[0]).toBe('One');
    expect(names([one({ askPick: { rank: 1 } }), ...rated(chipBudget(11) + 2)])[0]).toBe('One');
  });

  it.each([
    ['just below', ONE_LIGHT_LABEL_MIN_ZOOM - 0.01, ['R0']],
    ['at', ONE_LIGHT_LABEL_MIN_ZOOM, ['R0', 'One']],
    ['above', ONE_LIGHT_LABEL_MIN_ZOOM + 0.01, ['R0', 'One']],
  ])('offers it only once zoomed in: %s the threshold', (_, zoom, expected) => {
    expect(names([one(), ...rated(1)], zoom)).toEqual(expected);
  });

  it('labels from zoom 10.5', () => {
    expect(ONE_LIGHT_LABEL_MIN_ZOOM).toBe(10.5);
  });

  it('keeps the selection, an Ask pick and a door-named place when zoomed out', () => {
    const spots = [one(), ...rated(1)];
    expect(names(spots, 8, { selectedName: 'One' })).toEqual(['One', 'R0']);
    expect(names(spots, 8, { selectedName: 'One', inViewNames: new Set(['R0']) })).toEqual(['One', 'R0']);
    expect(names([one({ askPick: { rank: 1 } }), ...rated(1)], 8)).toEqual(['One', 'R0']);
    expect(names([one({ doorNamed: true }), ...rated(1)], 8)).toEqual(['R0', 'One']);
  });

  it('leaves rated places the same at either side of the threshold', () => {
    const spots = [one(), ...rated(3)];
    expect(names(spots, 8)).toEqual(['R0', 'R1', 'R2']);
    expect(names(rated(3), 8)).toEqual(['R0', 'R1', 'R2']);
  });

  it('offers no big-seas fallback chip for it until zoomed in, unless a door named it', () => {
    const fallback = (zoom, over) => fallbackChipSpots({
      spots: [one(over), ...rated(1)], zoom, suppressedNames: new Set(['One']),
    }).map((s) => s.name);
    expect(fallback(8)).toEqual([]);
    expect(fallback(11)).toEqual(['One']);
    expect(fallback(8, { doorNamed: true })).toEqual(['One']);
  });

  it('still badges a topic-marked one when zoomed out, with no chip', () => {
    const marked = one({ lat: 55, lng: -2, topicMarks: [{ name: 'Dust' }] });
    const frame = buildLabelFrame({
      width: 800,
      height: 500,
      zoom: 8,
      spots: [marked],
      selectedName: null,
      bigSeasChips: [],
      homeCoords: null,
      rings: false,
      reachMeasured: false,
      toPoint: () => ({ x: 400, y: 250 }),
      getBounds: null,
      pxPerKm: () => 1,
    });
    expect(frame.chips).toEqual([]);
    const placed = new Map();
    placeBadgesAlone(frame, placed, [], new Set());
    expect([...placed.keys()]).toEqual(['topic:One']);
  });
});

describe('the tide', () => {
  const bounds = { pad: () => ({ contains: () => true }) };

  it('leaves it out of the strip and its count', () => {
    const spots = [
      { name: 'Bay', coastal: true, tideTier: 'miss', lat: 55, lng: -1 },
      { name: 'One', coastal: true, oneLight: 'Sunrise only', lat: 55, lng: -1 },
    ];
    expect(coastalInView(spots, bounds).map((s) => s.name)).toEqual(['Bay']);
    const model = stripModel({ row: { kind: 'solar', tide: {} }, spots, bounds });
    expect(model.namedCoastal.map((s) => s.name)).toEqual(['Bay']);
  });

  it('leaves it out of the gate pool, so it alone offers no tide', () => {
    const { result } = renderHook(() => useMapTideCues({
      activeMapEvent: {
        id: 'w', kind: 'solar', eventType: 'SUNSET', tide: {},
      },
      scopedVisibleLocations: [{ ...RIGG, locationType: ['SEASCAPE'], tideType: ['HIGH'] }],
      tideViewBounds: bounds,
      evVerdicts: new Map(),
      isMobile: false,
      mapTideMode: 'AUTO',
      tideLocked: true,
    }));
    expect(result.current.tidePeekShown).toBe(false);
    expect(result.current.tideGatePool[0].oneLight).toBe('Sunrise only');
  });
});

describe('the place card', () => {
  beforeEach(() => { currentMap = makeMap(); });
  afterEach(() => { currentMap = null; document.body.innerHTML = ''; });

  const SUNRISE = {
    id: `solar:2026-06-16:SUNRISE`, kind: 'solar', eventType: 'SUNRISE', date: '2026-06-16', time: '04:30', badges: [],
  };
  const gloss = buildRegionGlossIndex([{
    date: TODAY,
    eventSummaries: [{
      targetType: 'SUNSET',
      regions: [{ regionName: LOCATION.regionName, glossHeadline: 'Clear', glossDetail: 'A settled coastal evening.' }],
    }],
  }]);

  async function mount(props = {}) {
    await act(async () => {
      render(
        <MapPlacePanel
          location={{ ...LOCATION, solarEventType: ['SUNRISE'] }}
          event={SUNSET_EVENT}
          rating={null}
          ratingKnown
          scoresKnown
          evRows={[SUNSET_EVENT, SUNRISE]}
          ratingFor={() => null}
          regionGlossIndex={gloss}
          userRole="PRO_USER"
          {...props}
        />,
      );
    });
  }
  const headline = () => screen.getByTestId('map-callout-score');
  const current = () => screen.getAllByTestId('map-callout-window')
    .find((c) => c.getAttribute('aria-current') === 'true');

  it('says "Sunrise only" in the headline and its cell, with no region reason or Lite door', async () => {
    await mount({ userRole: 'LITE_USER' });
    expect(headline()).toHaveTextContent(/^Sunrise only$/);
    expect(current()).toHaveTextContent('Sunrise only');
    expect(current()).toHaveAccessibleName(/sunrise only/);
    expect(screen.queryByText('A settled coastal evening.')).toBeNull();
    expect(screen.queryByTestId('map-callout-scores-door')).toBeNull();
  });

  it('says it of a past window too, never "Not scored"', async () => {
    const past = { ...SUNSET_EVENT, past: true };
    await mount({ event: past, evRows: [past] });
    expect(headline()).toHaveTextContent(/^Sunrise only$/);
    expect(current()).not.toHaveTextContent('Not scored');
  });

  it('keeps a ruled-out row Poor, with no sunrise word', async () => {
    await mount({
      scoreIndex: buildScoreIndex([scoreRow({ rating: null, displayVerdict: 'STAND_DOWN', triageReason: 'HIGH_CLOUD' })]),
    });
    expect(headline()).toHaveTextContent('Poor');
    expect(headline()).not.toHaveTextContent('Sunrise only');
  });

  it('keeps a rating, and the Lite door beside it', async () => {
    await mount({ rating: 4, userRole: 'LITE_USER' });
    expect(headline()).not.toHaveTextContent('Sunrise only');
    expect(screen.getByTestId('map-callout-scores-door')).toBeInTheDocument();
  });

  it('keeps a travel day\'s words', async () => {
    await mount({ travelDay: true });
    expect(headline()).toHaveTextContent('Not forecast');
    expect(headline()).not.toHaveTextContent('Sunrise only');
  });

  it('leaves a place with both lights as before, reason and door included', async () => {
    await mount({ location: LOCATION, userRole: 'LITE_USER' });
    expect(headline()).toHaveTextContent('Not scored yet');
    expect(screen.getByText('A settled coastal evening.')).toBeInTheDocument();
    expect(screen.getByTestId('map-callout-scores-door')).toBeInTheDocument();
  });
});

describe('the legend', () => {
  it('keys the hollow ring apart from the hatch', () => {
    render(<MapLegendPanel open onOpenChange={() => {}} handoverFraction={0} ringsEnabled onToggleRings={() => {}} />);
    const ring = screen.getByTestId('wf-legend-unrated-ring').parentElement;
    expect(ring).toHaveTextContent('no rating for this window');
    expect(ring).not.toHaveTextContent('not rated yet');
  });
});

describe('zooming across the threshold', () => {
  const h = setupLabelHarness({ zoom: ONE_LIGHT_LABEL_MIN_ZOOM - 0.1 });

  it('adds and removes the label as the map settles', async () => {
    currentMap = mapHolder.current;
    const spots = [{
      name: 'One', rid: 'Alone', lat: 55, lng: -2, rating: null, oneLight: 'Sunrise only',
    }];
    await renderLabels(h, <MapLabels spots={spots} />);
    expect(chips()).toHaveLength(0);
    const settle = async (zoom) => {
      currentMap.zoom = zoom;
      await act(async () => { currentMap.fire('zoomend'); });
      await h.frames.run();
    };
    await settle(ONE_LIGHT_LABEL_MIN_ZOOM);
    expect(chips()).toHaveLength(1);
    await settle(ONE_LIGHT_LABEL_MIN_ZOOM - 0.1);
    expect(chips()).toHaveLength(0);
    currentMap = null;
  });
});
