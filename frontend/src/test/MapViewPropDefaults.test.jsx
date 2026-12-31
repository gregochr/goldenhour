import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { mapViewState } from './mapViewMocks.jsx';
import { childProps, forgetChildProps, propShape, byCodeUnit } from './mapViewChildProbes.jsx';
import { fingerprint, differences } from './mapViewPropFingerprint.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import {
  TODAY, TOMORROW, AMBER, DAYS, heatProp, locations, cardsByKey,
} from './mapViewGlanceFixtures.js';
import { getWarnings } from '../api/warningsApi.js';
import { WarningsProvider } from '../context/WarningsContext.jsx';
import { buildRegionVerdictIndex } from '../utils/mapVerdict.js';
import { response } from './warningsFixture.js';
import { mapViewPropTypes } from '../components/MapView.propTypes.js';
import { MAP_VIEW_DEFAULTS } from '../components/map/mapViewDefaults.js';
import MapView from '../components/MapView.jsx';
import { NIGHTS_LOADING } from '../hooks/useNights.js';

installGlanceHooks();

const NO_DEFAULT = ['locations', 'date', 'autoEventType', 'homeCoords'];
const fixed = () => ({
  locations: locations(),
  date: TODAY,
  forecastDates: [TODAY, TOMORROW],
  autoEventType: 'SUNSET',
  heat: heatProp(),
  regionVerdictIndex: buildRegionVerdictIndex(DAYS),
  windowCardsByKey: cardsByKey(),
  onOpenList: () => true,
});

async function draw(props) {
  cleanup();
  forgetChildProps();
  getWarnings.mockResolvedValue(response([AMBER]));
  const element = (tick) => <WarningsProvider><MapView {...props} tick={tick} /></WarningsProvider>;
  let view;
  await act(async () => { view = render(element(0)); });
  return { view, element };
}

/** The fingerprint of the view over the shared props, with `name` left out, or given `value` when one is passed. */
async function printOf(name, ...value) {
  const props = fixed();
  delete props[name];
  if (value.length) [props[name]] = value;
  try {
    await draw(props);
  } catch (error) {
    return { threw: error.constructor.name };
  }
  return fingerprint();
}

/** The paths made new by a render in which nothing changed. */
async function renewedBy(props) {
  const { view, element } = await draw(props);
  const before = childProps();
  forgetChildProps();
  await act(async () => { view.rerender(element(1)); });
  const renewed = [];
  childProps().forEach((is, child) => {
    if (is) renewed.push(...propShape(before.get(child), is).renewed.map((path) => `${child}:${path}`));
  });
  return renewed.sort(byCodeUnit);
}

/** What each prop takes when it is left out. Written out here, not imported, so a changed default shows. */
const DEFAULTS = {
  dateChoice: null,
  onSelectDate: null,
  forecastDates: [],
  pastSolarWindows: [],
  briefingScores: new Map(),
  seasonalFeatures: [],
  origin: null,
  onOpenSettings: null,
  resizeNonce: null,
  paneVisible: true,
  heat: null,
  mapTideMode: 'auto',
  saveTideMode: null,
  scoreIndex: null,
  slotIndex: null,
  scoresKnown: false,
  regionGlossIndex: null,
  regionBestIndex: null,
  regionVerdictIndex: null,
  shapedLeadIndex: null,
  tideAlignmentIndex: null,
  eclipseIndex: null,
  reachById: null,
  planHandoff: null,
  askPicks: [],
  askSelectedRank: null,
  onSelectAskPick: null,
  askWindow: null,
  askAnswerId: null,
  onAskContext: null,
  askOffered: false,
  tideLocked: false,
  driveLocked: false,
  reachLens: null,
  reachMeasured: null,
  reachScope: null,
  askPhase: 'empty',
  panelShown: true,
  outcomeRatings: null,
  ratedCounts: null,
  canLoadOlder: false,
  olderDayDate: null,
  emptyOlderDayDate: null,
  olderDayLoading: null,
  onLoadOlderDay: null,
  bigSeas: [],
  hotTopics: [],
  nights: {
    status: 'loading', data: null, stamp: '', retry: NIGHTS_LOADING.retry,
  },
  interests: null,
  findPick: null,
  findOpen: false,
  windowCardsByKey: null,
  onOpenList: null,
  baseLight: null,
};

/** The falsy values a prop's type allows besides null and undefined. */
const FALSY = {
  dateChoice: 0,
  resizeNonce: 0,
  askSelectedRank: 0,
  askAnswerId: 0,
  paneVisible: false,
  scoresKnown: false,
  askOffered: false,
  tideLocked: false,
  driveLocked: false,
  reachMeasured: false,
  canLoadOlder: false,
  panelShown: false,
  findOpen: false,
  olderDayDate: '',
  emptyOlderDayDate: '',
  olderDayLoading: '',
};

const NAMES = Object.keys(DEFAULTS);
const WIDTHS = [['a desktop', false], ['a phone', true]];

it('has a default written here for every prop but the four that have none', () => {
  expect([...NAMES, ...NO_DEFAULT].sort(byCodeUnit)).toEqual(Object.keys(mapViewPropTypes).sort(byCodeUnit));
});

describe.each(WIDTHS)('MapView on %s', (_width, isMobile) => {
  beforeEach(() => { mapViewState.isMobile = isMobile; mapViewState.liteAlert = null; });

  it.each(NAMES)('draws the same with %s left out, undefined or given its default', async (name) => {
    const leftOut = await printOf(name);

    expect(leftOut.threw).toBeUndefined();
    expect(differences(leftOut, await printOf(name, undefined))).toEqual([]);
    expect(differences(leftOut, await printOf(name, DEFAULTS[name]))).toEqual([]);
  });
});

/** Given to both widths and seen on both. */
const DIFFERS_ON_EVERY_WIDTH = {
  'askAnswerId = 0': 'canvas.camera.askAnswerId',
  'askPhase = null': 'canvas.dismiss.askPhase',
  'askPicks = null': 'throws TypeError',
  'bigSeas = null': 'topLeft.pulldown.bigSeas.bigSeas',
  'briefingScores = null': 'throws TypeError',
  'forecastDates = null': 'throws TypeError',
  'homeCoords = null': 'canvas.chrome.homeCoords canvas.homeGeo',
  'nights = null': 'throws TypeError',
  'paneVisible = false': 'canvas.camera.paneVisible status.status.paneVisible',
  'paneVisible = null': 'canvas.camera.paneVisible status.status.paneVisible',
  'panelShown = false': 'canvas.panelShown',
  'panelShown = null': 'canvas.panelShown',
  'pastSolarWindows = null': 'throws TypeError',
  'resizeNonce = 0': 'canvas.dismiss.resizeNonce',
  'scoresKnown = null': 'canvas.card.ratingKnown canvas.card.scoresKnown',
};
const DIFFERS = {
  'a desktop': {
    ...DIFFERS_ON_EVERY_WIDTH,
    'canLoadOlder = null': 'topLeft.olderDay.canLoad',
    'driveLocked = null': 'toolbar.filtersPopoverProps.driveLocked',
    // The desktop's Filters panel reads it only once open; the phone mounts its copy, which throws.
    'seasonalFeatures = null': 'toolbar.filtersPopoverProps.seasonalFeatures',
    'tideLocked = null': 'toolbar.tide.locked',
  },
  'a phone': {
    ...DIFFERS_ON_EVERY_WIDTH,
    'askOffered = null': 'phonePeek.ask.rowOn',
    'canLoadOlder = null': 'phonePeek.windows.canLoadOlder topLeft.olderDay.canLoad',
    'driveLocked = null': 'phonePeek.hosts.filtersPopoverProps.driveLocked',
    'mapTideMode = null': 'phonePeek.tide.mode',
    'seasonalFeatures = null': 'throws TypeError',
    'tideLocked = null': 'phonePeek.tide.locked',
  },
};

describe.each(WIDTHS)('a prop given null or a falsy value on %s', (width, isMobile) => {
  beforeEach(() => { mapViewState.isMobile = isMobile; mapViewState.liteAlert = null; });

  it('is not given the default: what differs from the prop left out is as recorded', async () => {
    const seen = {};
    for (const name of [...NAMES, ...NO_DEFAULT.filter((n) => n !== 'locations')]) {
      const leftOut = await printOf(name);
      const values = [null, ...(name in FALSY ? [FALSY[name]] : [])];
      for (const value of values) {
        const given = await printOf(name, value);
        const found = given.threw ? `throws ${given.threw}` : differences(leftOut, given).join(' ');
        if (found) seen[`${name} = ${JSON.stringify(value)}`] = found;
      }
    }

    expect(seen).toEqual(DIFFERS[width]);
  });
});

describe('an object or list left out', () => {
  beforeEach(() => { mapViewState.isMobile = false; });
  const OBJECT_DEFAULTS = NAMES.filter((name) => typeof DEFAULTS[name] === 'object' && DEFAULTS[name] !== null);

  it.each(OBJECT_DEFAULTS)('keeps the identity recorded for %s across a render', async (name) => {
    const props = fixed();
    delete props[name];
    const leftOut = await renewedBy(props);
    const given = await renewedBy({ ...props, [name]: DEFAULTS[name] });

    expect(leftOut.filter((path) => !given.includes(path))).toEqual([]);
  });
});

// Last, so it reads the shared empties after every render above has been handed them.
it('holds the written defaults, and no render writes to the shared empties', () => {
  // Read on the shared map itself: a write would also reach the written `DEFAULTS`, which some renders are handed.
  expect(MAP_VIEW_DEFAULTS.briefingScores.size).toBe(0);
  expect(MAP_VIEW_DEFAULTS).toStrictEqual(DEFAULTS);
  expect(Object.isFrozen(MAP_VIEW_DEFAULTS)).toBe(true);
});
