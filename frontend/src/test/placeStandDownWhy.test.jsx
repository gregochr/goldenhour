/**
 * The one sentence under a "Stood down" verdict (near-term-cloud-line-plan.md §2). It is read from the SCORE row alone,
 * so it can never sit under a rating, under "Not rated" (a retracted stand-down whose forecast row keeps its reason),
 * or on a window or place it was not written for.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, render, screen,
} from '@testing-library/react';
import { buildScoreIndex, buildSlotIndex } from '../utils/locationSheet.js';
import { standDownSentence } from '../utils/standDown.js';
import {
  LOCATION, SUNSET_EVENT, TODAY, makeMap, scoreRow,
} from './placePanelKit.jsx';

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));

import MapPlacePanel from '../components/map/MapPlacePanel.jsx';

const CLOUD = 'Low cloud is forecast where the sun meets the horizon, so its light is unlikely to get through.';
const RAIN = 'Rain is forecast around this time.';
const FOG = 'Fog or thick haze is forecast, so there may be little to see.';

beforeEach(() => { currentMap = makeMap(); });
afterEach(() => {
  currentMap = null;
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

const stoodRow = (overrides = {}) => scoreRow({
  rating: null, summary: null, displayVerdict: 'STAND_DOWN', triageReason: 'HIGH_CLOUD', ...overrides,
});

/** A location whose forecast row for the window carries its own triage reason. */
const withForecast = (location, triageReason = 'HIGH_CLOUD') => ({
  ...location,
  forecastsByDate: new Map([[TODAY, { sunset: { triageReason } }]]),
});

async function mount({ row = stoodRow(), ...props } = {}) {
  await act(async () => {
    render(
      <MapPlacePanel
        location={LOCATION}
        event={SUNSET_EVENT}
        rating={null}
        ratingKnown
        scoreIndex={buildScoreIndex(row ? [row] : [])}
        {...props}
      />,
    );
  });
}

const why = () => screen.queryByTestId('map-callout-standdown-why');

describe('standDownSentence', () => {
  it.each([['HIGH_CLOUD', CLOUD], ['PRECIPITATION', RAIN], ['LOW_VISIBILITY', FOG]])(
    'words %s', (reason, sentence) => { expect(standDownSentence(reason)).toBe(sentence); },
  );

  it.each([['GENERIC'], ['TIDE_MISALIGNED'], ['NOVEL'], ['toString'], [null], [undefined]])(
    'says nothing for %s', (reason) => { expect(standDownSentence(reason)).toBeNull(); },
  );
});

describe('buildScoreIndex — the served reason', () => {
  const entry = (triageReason) => buildScoreIndex([stoodRow({ triageReason })]).byId.values().next().value;

  it.each([
    ['a string', ' HIGH_CLOUD ', 'HIGH_CLOUD'],
    ['an object', { name: 'PRECIPITATION' }, 'PRECIPITATION'],
    ['blank', '  ', null],
    ['missing', undefined, null],
  ])('carries %s', (_, served, expected) => {
    expect(entry(served).triageReason).toBe(expected);
  });
});

describe('the place card\'s stand-down sentence', () => {
  it.each([['HIGH_CLOUD', CLOUD], ['PRECIPITATION', RAIN], ['LOW_VISIBILITY', FOG]])(
    'says %s directly under the verdict', async (triageReason, sentence) => {
      await mount({ row: stoodRow({ triageReason }) });
      expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^Poor$/);
      expect(why().textContent).toBe(sentence);
      expect(screen.getByTestId('map-callout-verdict').nextElementSibling).toBe(why());
    },
  );

  it.each([['GENERIC'], ['NOVEL']])('reads "Poor" for %s, with no sentence', async (triageReason) => {
    await mount({ row: stoodRow({ triageReason }) });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^Poor$/);
    expect(why()).toBeNull();
  });

  const tideSlotIndex = () => buildSlotIndex([{
    date: TODAY,
    eventSummaries: [{
      targetType: 'SUNSET',
      regions: [{ slots: [{
        locationId: LOCATION.id, locationName: LOCATION.name, solarEventTime: `${TODAY}T20:10:00`, displayVerdict: 'STAND_DOWN',
      }] }],
    }],
  }]);

  // A tide-only stand-down reaches Lite as the briefing slot alone: there is no score row for it.
  it('reads "Not rated", never "Poor", with no sentence for a Lite reader\'s slot-only tide stand-down', async () => {
    await mount({ row: null, slotIndex: tideSlotIndex(), userRole: 'LITE_USER' });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^Not rated/);
    expect(why()).toBeNull();
  });

  it.each([['TIDE_MISALIGNED', 'PRO_USER'], [null, 'PRO_USER']])(
    'reads "Not rated", never "Poor", with no sentence for a %s reason (%s)', async (triageReason, userRole) => {
      await mount({ row: stoodRow({ triageReason }), userRole });
      expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^Not rated/);
      expect(why()).toBeNull();
    },
  );

  it.each([
    ['the place is rated', { rating: 3 }],
    ['the window is past', { event: { ...SUNSET_EVENT, past: true } }],
    ['the place is a wood', { location: { ...LOCATION, locationType: ['LANDSCAPE', 'WOODLAND'] } }],
    ['the place is an enclosed wood', { location: { ...LOCATION, locationType: ['WOODLAND'] } }],
    ['the day is a travel day', { travelDay: true }],
    ['the place is outside a Lite reader\'s picks', { outsidePicks: true, userRole: 'LITE_USER' }],
    ['the answer is still loading', { ratingKnown: false }],
  ])('says nothing when %s', async (_, props) => {
    await mount(props);
    expect(screen.getByTestId('map-callout-verdict')).toBeInTheDocument();
    expect(why()).toBeNull();
  });

  it('says nothing under "Not rated", though the forecast row keeps its reason', async () => {
    await mount({
      row: stoodRow({ displayVerdict: 'UNRATED', triageReason: null }),
      location: withForecast(LOCATION),
    });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Not rated');
    expect(why()).toBeNull();
  });

  it('says nothing under "Not rated" even where the score row itself still carries a reason', async () => {
    await mount({ row: stoodRow({ displayVerdict: 'UNRATED' }) });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Not rated');
    expect(why()).toBeNull();
  });

  it('says nothing where the word comes from the briefing slot, not the score row', async () => {
    const slotIndex = buildSlotIndex([{
      date: TODAY,
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{ slots: [{
          locationId: LOCATION.id, locationName: LOCATION.name, solarEventTime: `${TODAY}T20:10:00`, displayVerdict: 'STAND_DOWN',
        }] }],
      }],
    }]);
    await mount({ row: stoodRow({ displayVerdict: null }), slotIndex });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^Not rated/);
    expect(why()).toBeNull();
  });

  it('says nothing where only the forecast row knows of the stand-down', async () => {
    await mount({ row: null, location: withForecast(LOCATION) });
    expect(why()).toBeNull();
  });

  it('keeps the region\'s written reason beside the sentence', async () => {
    const regionGlossIndex = new Map([[`${TODAY}|SUNSET|North East`, { headline: null, detail: 'Cloud banks up offshore.' }]]);
    await mount({ regionGlossIndex });
    expect(why().textContent).toBe(CLOUD);
    expect(screen.getByTestId('map-callout-reason')).toHaveTextContent('Cloud banks up offshore.');
  });
});
