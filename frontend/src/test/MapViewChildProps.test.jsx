/**
 * What `MapView` hands each of its own children: every prop path, the ones that are a new object or function on a render
 * in which nothing changed, the ones that are undefined or null, and the paths that share one value. Recorded before mapview-split-plan.md M24 moved the props
 * into builders, so a prop dropped, swapped, added or made unstable by the move shows here.
 */
import React from 'react';
import {
  describe, it, expect, beforeEach, vi,
} from 'vitest';
import {
  act, fireEvent, render, screen,
} from '@testing-library/react';
import { mapViewState } from './mapViewMocks.jsx';
import {
  childProps, forgetChildProps, propShape, sharedValues,
} from './mapViewChildProbes.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import {
  TODAY, TOMORROW, AMBER, DAYS, heatProp, locations, cardsByKey,
} from './mapViewGlanceFixtures.js';
import {
  ON_EVERY_WIDTH, ON_DESKTOP_ONLY, ON_A_PHONE_ONLY, SHARED_VALUES,
} from './mapViewChildPropsExpected.js';
import { getWarnings } from '../api/warningsApi.js';
import { getAuroraForecastAvailableDates, getAuroraForecastResults } from '../api/auroraApi.js';
import { getAstroAvailableDates, getAstroConditions } from '../api/astroApi.js';
import { buildMapToolbarProps } from '../components/map/mapToolbarProps.js';
import { WarningsProvider } from '../context/WarningsContext.jsx';
import { buildRegionVerdictIndex } from '../utils/mapVerdict.js';
import { response } from './warningsFixture.js';
import MapView from '../components/MapView.jsx';
import { MapScreenContext } from '../context/MapScreenContext.jsx';

installGlanceHooks();
beforeEach(() => { mapViewState.liteAlert = null; });

/** The view over props that keep their identity from render to render; `again` renders it with nothing else changed. */
async function renderFixed(extra = {}, Around = React.Fragment) {
  getWarnings.mockResolvedValue(response([AMBER]));
  const fixed = {
    locations: locations(),
    date: TODAY,
    forecastDates: [TODAY, TOMORROW],
    autoEventType: 'SUNSET',
    heat: heatProp(),
    regionVerdictIndex: buildRegionVerdictIndex(DAYS),
    windowCardsByKey: cardsByKey(),
    onOpenList: () => true,
    ...extra,
  };
  // `tick` is no prop of the view's: it only gets past `React.memo`.
  const element = (tick) => (
    <Around><WarningsProvider><MapView {...fixed} tick={tick} /></WarningsProvider></Around>
  );
  let view;
  await act(async () => { view = render(element(0)); });
  return {
    again: async () => {
      const before = childProps();
      forgetChildProps();
      await act(async () => { view.rerender(element(1)); });
      return { before, after: childProps() };
    },
  };
}

const sorted = (list) => [...list].sort();

/** Every child drawn, as `{name: {names, renewed}}`, from one render and the next. */
async function shapes() {
  forgetChildProps();
  const view = await renderFixed();
  const { before, after } = await view.again();
  const drawn = [...after].filter(([, props]) => props);
  return {
    after,
    shapes: Object.fromEntries(drawn.map(([name, props]) => [name, propShape(before.get(name), props)])),
  };
}

const expected = (tables) => Object.fromEntries(Object.entries(Object.assign({}, ...tables)).map(
  ([name, groups]) => [name, Object.fromEntries(Object.entries(groups).map(([group, paths]) => [group, sorted(paths)]))],
));

/** The shared-value groups of one width: the paths of the children it draws, and only the groups still a pair. */
const groupsFor = (children) => SHARED_VALUES
  .map((group) => group.split(/\s+/).filter((path) => children.get(path.split(':')[0])))
  .filter((paths) => paths.length > 1)
  .map(sorted)
  .sort();

describe.each([
  ['a desktop', false, ON_DESKTOP_ONLY],
  ['a phone', true, ON_A_PHONE_ONLY],
])('the children of the map on %s', (_width, isMobile, own) => {
  it('take the props recorded for them, new and kept as recorded', async () => {
    mapViewState.isMobile = isMobile;
    const drawn = await shapes();

    expect(drawn.shapes).toEqual(expected([ON_EVERY_WIDTH, own]));
  });

  it('share the functions, refs and lists recorded as one value', async () => {
    mapViewState.isMobile = isMobile;
    const drawn = await shapes();

    expect(sharedValues(drawn.after)).toEqual(groupsFor(drawn.after));
  });
});

describe('the props that are there only in their state', () => {
  const press = (testId) => act(async () => { fireEvent.click(screen.getByTestId(testId)); });
  const keysOf = (value) => Object.keys(value).sort();

  it('hand the top-left chrome a warning lens once a warning\'s places are picked out', async () => {
    forgetChildProps();
    await renderFixed();
    await press('map-warning-row');
    await press('window-warning-places-door');

    const { lens } = childProps().get('topLeft');
    expect(keysOf(lens)).toEqual([
      'applies', 'hidden', 'onClear', 'regionId', 'showFooter', 'stripRef', 'warning',
    ]);
    expect(lens).toMatchObject({ applies: true, showFooter: false, warning: { warningId: 'a' } });
  });

  it('hand the phone the line that says what a door narrowed the map to', async () => {
    mapViewState.isMobile = true;
    forgetChildProps();
    await renderFixed({
      planHandoff: {
        source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET', focusNames: ['Tynemouth'],
      },
    });

    const line = childProps().get('lensLine');
    expect(keysOf(line)).toEqual(['onClear', 'text']);
    expect(line.text).toMatch(/1 spot/);
  });
});

describe('what a prop holds in the states the shared fixtures do not reach', () => {
  const press = (testId) => act(async () => { fireEvent.click(screen.getByTestId(testId)); });
  const select = (name) => act(async () => { mapViewState.labelProps.onSelect(name); });
  const latest = (child) => childProps().get(child);

  it('hands on no best bet, and no List reason, with no card for the window and no List door', async () => {
    forgetChildProps();
    await renderFixed({ windowCardsByKey: new Map(), onOpenList: null });
    await select('Bamburgh');

    expect(latest('canvas').card.bestPick).toBeNull();
    expect(latest('toolbar').list).toMatchObject({ offered: false, reason: null });
  });

  it('pads Ask\'s camera by the phone place sheet\'s height and its own resting height', async () => {
    mapViewState.isMobile = true;
    forgetChildProps();
    await renderFixed();
    await select('Bamburgh');
    await act(async () => { mapViewState.onSheetHeight(200); });

    expect(latest('canvas').camera.placeCover).toBe(274);
    expect(latest('canvas').camera.askInset).toEqual({
      top: 0, right: 0, bottom: 0, left: 0,
    });
  });

  it('leaves the origin row out of the desktop\'s pull-down', async () => {
    const Around = ({ children }) => (
      <MapScreenContext.Provider value={{ open: true, originSlot: <span>Home</span> }}>
        {children}
      </MapScreenContext.Provider>
    );
    forgetChildProps();
    await renderFixed({}, Around);

    expect(latest('topLeft').pulldown.origin).toBeNull();
  });

  it('keys no ground in the legend on an astro window', async () => {
    getAstroAvailableDates.mockResolvedValue([TODAY]);
    getAstroConditions.mockResolvedValue([{ locationName: 'Bamburgh', stars: 4, cloudPenalty: 0 }]);
    forgetChildProps();
    await renderFixed({ autoEventType: 'ASTRO' });

    expect(latest('canvas').selection.activeMapEvent.kind).toBe('astro');
    expect(latest('bottomLeft').legend.groundKey).toBe(false);
  });

  it('tells Ask\'s camera which answer a later press overtook', async () => {
    const Around = ({ children }) => (
      <MapScreenContext.Provider value={{ open: true, askOvertakenAnswer: 5 }}>
        {children}
      </MapScreenContext.Provider>
    );
    forgetChildProps();
    await renderFixed({}, Around);

    expect(latest('canvas').camera.overtakenAnswerId).toBe(5);
  });

  it('names the open place to the warning rows', async () => {
    forgetChildProps();
    await renderFixed();
    expect(latest('topLeft').warnings.openPlaceId).toBeUndefined();
    await select('Bamburgh');

    expect(latest('topLeft').warnings.openPlaceId).toBe(1);
  });

  it.each([
    ['says the drilldown is about the reader\'s area when they have a home', true],
    ['does not call the drilldown\'s scope an area with no home', false],
  ])('%s', async (_name, hasHome) => {
    forgetChildProps();
    await renderFixed({ heat: { ...heatProp(), hasHome } });
    await press('wf-win-pill');
    await press('wf-win-more');

    expect(latest('drilldown').window.scopeIsArea).toBe(hasHome);
  });

  it('will not show an Ask pick at a place with no latitude', async () => {
    mapViewState.isMobile = true;
    forgetChildProps();
    await renderFixed({ locations: locations().map((l) => (l.name === 'Tynemouth' ? { ...l, lat: null } : l)) });

    const { canShowPick } = latest('phonePeek').ask;
    expect(canShowPick({ locationId: 2, name: 'Tynemouth' })).toBe(false);
    expect(canShowPick({ locationId: 1, name: 'Bamburgh' })).toBe(true);
  });

  it('gives the desktop tide strip the sunrise as its sunrise and the sunset as its sunset', () => {
    const tideStrip = { tideStripSunriseTime: 'up', tideStripSunsetTime: 'down' };
    const { tide } = buildMapToolbarProps({ tideStrip, tideUpsell: {}, tideUpsellAnchors: {} });

    expect(tide).toMatchObject({ sunriseTime: 'up', sunsetTime: 'down' });
  });

  it('keys no ground in the legend on an aurora window', async () => {
    getAuroraForecastAvailableDates.mockResolvedValue([TODAY]);
    getAuroraForecastResults.mockResolvedValue([{ locationName: 'Bamburgh', stars: 4 }]);
    forgetChildProps();
    await renderFixed({ autoEventType: 'AURORA' });

    expect(latest('canvas').isAuroraMode).toBe(true);
    expect(latest('bottomLeft').legend.groundKey).toBe(false);
  });

  it('draws the viewline offer in the corner only while no place is open on a desktop', async () => {
    mapViewState.role = 'LITE_USER';
    mapViewState.liteAlert = { active: true, level: 'STRONG', currentNightEndsAt: null };
    forgetChildProps();
    await renderFixed();
    expect(latest('bottomLeft').viewlineUpsell.show).toBe(true);
    await select('Bamburgh');

    expect(latest('bottomLeft').viewlineUpsell.show).toBe(false);
  });

  it('keeps the viewline offer in the phone\'s corner with a place open', async () => {
    mapViewState.role = 'LITE_USER';
    mapViewState.isMobile = true;
    mapViewState.liteAlert = { active: true, level: 'STRONG', currentNightEndsAt: null };
    forgetChildProps();
    await renderFixed();
    await select('Bamburgh');

    expect(latest('bottomLeft').viewlineUpsell.show).toBe(true);
  });

  it('will not show an Ask pick at a place that is switched off', async () => {
    mapViewState.isMobile = true;
    forgetChildProps();
    await renderFixed({ locations: locations().map((l) => ({ ...l, enabled: l.name !== 'Tynemouth' })) });

    const { canShowPick } = latest('phonePeek').ask;
    expect(canShowPick({ locationId: 2, name: 'Tynemouth' })).toBe(false);
    expect(canShowPick({ locationId: 1, name: 'Bamburgh' })).toBe(true);
  });

  it('draws the drilldown\'s panels as the map frame\'s own children', async () => {
    forgetChildProps();
    await renderFixed();
    await press('wf-win-pill');
    await press('wf-win-more');

    expect(screen.getByTestId('wf-win-panel').parentElement).toBe(screen.getByTestId('map-container'));
  });
});

describe('the callbacks MapView hands its children', () => {
  const latest = (child) => childProps().get(child);
  const call = (fn) => act(async () => { fn(); });
  const mount = async (extra) => {
    forgetChildProps();
    await renderFixed(extra);
  };

  it('moves to another window on a High-water press, saying so, and stays put on the window it is on', async () => {
    await mount();
    const rowOnScreen = latest('canvas').selection.activeMapEvent;
    const other = latest('topLeft').pulldown.bigSeas.events.find((row) => row.id !== rowOnScreen.id);

    await call(() => latest('topLeft').pulldown.bigSeas.onSelectHw(null));
    await call(() => latest('topLeft').pulldown.bigSeas.onSelectHw(rowOnScreen, 'never said'));
    expect(latest('canvas').selection.activeMapEvent.id).toBe(rowOnScreen.id);

    await call(() => latest('topLeft').pulldown.bigSeas.onSelectHw(other, 'Window moved'));
    expect(latest('canvas').selection.activeMapEvent.id).toBe(other.id);
    expect(screen.getByTestId('map-status')).toHaveTextContent('Window moved');
  });

  it('drops an open warning that is not in force for the window', async () => {
    await mount();
    await call(() => latest('topLeft').warnings.onToggle('withdrawn'));

    expect(latest('topLeft').warnings.openId).toBeNull();
  });

  it('opens the pull-down, and a close of it leaves another menu open', async () => {
    await mount();
    await call(() => latest('topLeft').pulldown.onOpenChange(true));
    expect(latest('topLeft').pulldown.open).toBe(true);
    await call(() => latest('topLeft').pulldown.onOpenChange(false));
    expect(latest('topLeft').pulldown.open).toBe(false);

    await call(() => latest('topLeft').windowControl.onOpenChange(true));
    await call(() => latest('topLeft').pulldown.onOpenChange(false));
    expect(latest('topLeft').windowControl.open).toBe(true);
  });

  it('opens a panel row\'s place by name when the row carries no id', async () => {
    await mount();
    await call(() => latest('drilldown').region.onSelectLocation({ name: 'Bamburgh' }));

    expect(latest('canvas').labels.selectedName).toBe('Bamburgh');
  });

  it('takes an Ask pick with no location id by its name', async () => {
    mapViewState.isMobile = true;
    const onSelectAskPick = vi.fn();
    await mount({
      onSelectAskPick,
      askPicks: [{
        rank: 1, locationId: 1, name: 'Bamburgh', label: 'Pick 1', date: TODAY, eventType: 'SUNSET',
      }],
    });

    expect(latest('phonePeek').ask.canShowPick({ name: 'Bamburgh' })).toBe(true);
    await call(() => latest('phonePeek').ask.onShowPick({ rank: 1 }));
    expect(onSelectAskPick).toHaveBeenCalledWith(1);
  });

  it('puts the viewline offer away once it is dismissed', async () => {
    mapViewState.role = 'LITE_USER';
    mapViewState.liteAlert = { active: true, level: 'STRONG', currentNightEndsAt: null };
    await mount();
    await call(() => latest('bottomLeft').viewlineUpsell.onDismiss());

    expect(latest('bottomLeft').viewlineUpsell.show).toBe(false);
  });
});
