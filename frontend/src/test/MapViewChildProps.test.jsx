/**
 * What `MapView` hands each of its own children: every prop path, the ones that are a new object or function on a render
 * in which nothing changed, the ones that are undefined or null, and the paths that share one value. Recorded before mapview-split-plan.md M24 moved the props
 * into builders, so a prop dropped, swapped, added or made unstable by the move shows here.
 */
import React from 'react';
import {
  describe, it, expect,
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
import { WarningsProvider } from '../context/WarningsContext.jsx';
import { buildRegionVerdictIndex } from '../utils/mapVerdict.js';
import { response } from './warningsFixture.js';
import MapView from '../components/MapView.jsx';

installGlanceHooks();

/** The view over props that keep their identity from render to render; `again` renders it with nothing else changed. */
async function renderFixed(extra = {}) {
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
    <WarningsProvider><MapView {...fixed} tick={tick} /></WarningsProvider>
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
