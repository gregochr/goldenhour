/**
 * The REAL mount chain — `WindowFirstMapPane` → `MapView` → `MapLabels` → `MapCallout` — with
 * NEITHER `MapLabels` NOR `MapCallout` mocked away (map-tab-v2-plan.md §3 P9).
 *
 * <h2>Why this file exists</h2>
 *
 * <p>Every other P9 test drives one link of this chain at a time with a stand-in for its
 * neighbour: `MapCallout.test.jsx` mounts the callout directly with hand-built props;
 * `MapViewChipSelect.test.jsx`/`MapViewSelectionOrdering.test.jsx` mount `MapView` with `MapLabels`
 * (and, in the latter, `MapCallout` too) replaced by a probe. That is the right level for what each
 * of those files is actually testing — but it is exactly why a REAL regression in how the real chip
 * and the real callout interact through the real `MapView` (a chip click that reached `onSelect`
 * correctly, then had the selection wiped by the SAME click bubbling into Leaflet's own background-
 * click handler) passed every one of them and only showed up live, in a browser. This file drives
 * the chain the way `WindowFirstMapPaneHeat.test.jsx` drives `WindowFirstMapPane` itself — through
 * the real component, off a mocked `useWindowFirstBriefing` context — but, unlike that file, does
 * NOT stub `MapView` (or anything beneath it that owns the click path): a click on a REAL rendered
 * chip must produce a REAL `MapCallout` in the DOM, named for the location it was clicked for.
 */
import {
  chain, newFakeMap,
} from './askChainMocks.jsx';
import { withMeasuredLayout } from './measuredLayoutKit.js';
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, render, fireEvent, screen } from '@testing-library/react';

import WindowFirstMapPane from '../components/WindowFirstMapPane.jsx';

const TODAY = '2026-08-11';
const SPOT_ID = 1;
const SPOT_NAME = 'Bamburgh Beach';

const HEAT_SPOTS = [{
  id: SPOT_ID, name: SPOT_NAME, lat: 55.61, lng: -1.71, regionName: 'North East', rid: 'North East', bortleClass: 4, scores: [5],
}];

const HEAT_STRIP_CARDS = [{
  key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', label: 'Tonight sunset', time: '19:53', bestRating: 5, confidence: 'high', badges: [],
}];

const REACH = new Map([[SPOT_ID, { driveMinutes: 42, distanceMiles: 10 }]]);

function briefingContext(overrides = {}) {
  return {
    heatSpots: HEAT_SPOTS,
    heatPointSets: new Map([[`${TODAY}:SUNSET`, []]]),
    heatStripCards: HEAT_STRIP_CARDS,
    reachById: REACH,
    effectiveReachById: REACH,
    homePlace: 'Newcastle upon Tyne',
    todayStr: TODAY,
    origin: null,
    scoreRows: [],
    scoresLoaded: true,
    briefing: { days: [] },
    ...overrides,
  };
}

function makeLocation() {
  return {
    id: SPOT_ID,
    name: SPOT_NAME,
    lat: 55.61,
    lon: -1.71,
    regionName: 'North East',
    bortleClass: 4,
    locationType: ['SEASCAPE'],
    forecastsByDate: new Map([[TODAY, {
      sunset: { rating: 5, solarEventTime: `${TODAY}T19:53:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
    }]]),
  };
}

async function renderPane(props = {}) {
  chain.briefing = briefingContext();
  // RTL's OWN render root — its OWN node, separate from the fake map's `container` (see `askChainMocks.jsx`'s
  // class doc for why the two must never be the same node). The fake map has to exist before the
  // first render commits `MapLabels`' own `useState(() => map.createPane(...))` initialiser, which
  // runs during render, before any effect — so it is built ahead of the `render` call, not after.
  const rtlRoot = document.createElement('div');
  document.body.appendChild(rtlRoot);
  newFakeMap();
  let result;
  await act(async () => {
    result = render(
      <WindowFirstMapPane
        locations={[makeLocation()]}
        dates={[TODAY]}
        selectedDate={TODAY}
        onSelectDate={vi.fn()}
        autoEventType="SUNSET"
        {...props}
      />,
      { container: rtlRoot },
    );
  });
  return result;
}

let restoreLayout;
beforeEach(() => {
  restoreLayout = withMeasuredLayout(90, 22);
  localStorage.clear();
});

afterEach(() => {
  restoreLayout();
  chain.briefing = null;
  localStorage.clear();
  vi.clearAllMocks();
});

describe('the real chain — WindowFirstMapPane → MapView → MapLabels → MapCallout', () => {
  it('renders a real, clickable location chip for the seeded location', async () => {
    await renderPane();
    const chip = await screen.findByRole('button', { name: new RegExp(SPOT_NAME) });
    expect(chip).toBeInTheDocument();
  });

  it('a chip click produces a REAL MapCallout in the DOM, named for the clicked location', async () => {
    await renderPane();
    const chip = await screen.findByRole('button', { name: new RegExp(SPOT_NAME) });

    await act(async () => { fireEvent.click(chip); });

    const callout = await screen.findByTestId('map-callout');
    expect(callout).toHaveTextContent(SPOT_NAME);
    // The regression this file exists to catch: the selection surviving the SAME click, not just
    // existing for one render before something else (`MapBackgroundClickController`, most recently)
    // silently clears it back out.
    expect(screen.getByTestId('map-callout')).toBeInTheDocument();
  });

  it('the selection ring appears alongside the callout', async () => {
    await renderPane();
    const chip = await screen.findByRole('button', { name: new RegExp(SPOT_NAME) });
    await act(async () => { fireEvent.click(chip); });

    expect(await screen.findByTestId('map-selection-ring')).toBeInTheDocument();
  });
});
