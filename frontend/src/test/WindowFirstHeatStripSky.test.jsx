/**
 * The This week card's sky row, the pick's own symbol and the friendly clear-morning line
 * (docs/engineering/sky-symbols-plan.md, SK2).
 *
 * <p>What breaks if these fail: a Poor-but-clear card that reads as only "Poor", a row that appears and disappears and
 * so lets neighbours' rows part, a symbol on a pick the card has just said is withheld, or a clear line on a wet,
 * unsettled or Maybe card. jsdom applies no layout, so the "reserved so one baseline holds" claim is asserted as the
 * element being PRESENT and empty; its height is measured in a browser (screen-spec §4).
 */
import React from 'react';
import {
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import WindowFirstHeatStrip from '../components/WindowFirstHeatStrip.jsx';

vi.mock('../utils/heatField.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    load: vi.fn(() => Promise.resolve({ type: 'FeatureCollection', features: [] })),
    land: vi.fn(() => ({ type: 'FeatureCollection', features: [] })),
    drawGeo: vi.fn(() => null),
  };
});
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn(() => false) }));

const TODAY = '2026-10-05';
const LINE_MORNING = 'Not one for the camera, but a lovely clear morning.';
const LINE_EVENING = 'Not one for the camera, but a lovely clear evening.';

const spot = (n, sky, over = {}) => ({
  key: String(n),
  locationId: n,
  locationName: `Place ${n}`,
  regionName: 'North York Moors & Coast',
  rating: 2,
  sky,
  driveMinutes: 30,
  solarEventTime: `${TODAY}T06:41:00`,
  ...over,
});
const poolOf = (...skies) => skies.map((sky, i) => spot(i + 1, sky));
const repeat = (sky, n) => Array.from({ length: n }, () => sky);

const card = (over = {}) => {
  const pool = over.pool ?? [];
  return {
    key: `${TODAY}:SUNRISE`,
    date: TODAY,
    targetType: 'SUNRISE',
    dow: 'Mon',
    sunrise: true,
    label: 'Tonight Sunrise',
    time: '06:41',
    verdict: 'STAND_DOWN',
    verdictLabel: 'Poor',
    bestRating: 2,
    pickKind: null,
    away: false,
    confidence: 'high',
    reachMeasured: true,
    reachTotal: pool.length,
    reachLimitMinutes: 45,
    bestReach: pool[0] ?? null,
    badges: [],
    ...over,
    pool,
  };
};

let originalGetContext;
beforeEach(() => {
  originalGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = () => ({});
});
afterEach(() => {
  cleanup();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  vi.clearAllMocks();
});

async function renderCards(cards, props = {}) {
  await act(async () => {
    render(
      <WindowFirstHeatStrip
        cards={cards}
        pointSets={new Map(cards.filter((c) => !c.away).map((c) => [c.key, [{
          id: 1, name: 'Place 1', lat: 54.49, lng: -0.61, rid: 'North York Moors & Coast', r: [2],
        }]]))}
        spots={[{
          id: 1, name: 'Place 1', lat: 54.49, lng: -0.61, regionName: 'North York Moors & Coast',
          rid: 'North York Moors & Coast', skySubject: true, bortleClass: 3, scores: [2],
        }]}
        todayStr={TODAY}
        onOpenWindow={() => {}}
        {...props}
      />,
    );
  });
}

const nameOf = () => {
  const button = screen.getByTestId('wf-heat-card-button');
  return document.getElementById(button.getAttribute('aria-labelledby')).textContent;
};

describe('the sky row', () => {
  it('prints the common sky and its share in tenths, hidden from the tree', async () => {
    await renderCards([card({ pool: poolOf(...repeat('CLEAR', 9), 'CLOUDY') })]);
    const row = screen.getByTestId('wf-heat-sky');
    expect(row).toHaveAttribute('aria-hidden', 'true');
    expect(within(row).getByTestId('wf-heat-sky-word')).toHaveTextContent('Clear');
    expect(within(row).getByTestId('wf-heat-sky-share')).toHaveTextContent('9 in 10 places');
    expect(row.querySelector('svg')).toHaveAttribute('data-sky', 'CLEAR');
  });

  it('spells a small pool as a plain count', async () => {
    await renderCards([card({ pool: poolOf('HIGH_CLOUD', 'HIGH_CLOUD', 'CLOUDY'), verdict: 'MAYBE' })]);
    expect(screen.getByTestId('wf-heat-sky-word')).toHaveTextContent('High cloud');
    expect(screen.getByTestId('wf-heat-sky-share')).toHaveTextContent('2 of 3 places');
  });

  it('is reserved, present and empty, when no place has a sky, so neighbours keep one baseline', async () => {
    await renderCards([card({ pool: poolOf(null, null) })]);
    const row = screen.getByTestId('wf-heat-sky');
    expect(row).toBeEmptyDOMElement();
    expect(row).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByTestId('wf-heat-sky-word')).toBeNull();
  });

  it('is reserved on an empty pool too, and absent on an away day', async () => {
    await renderCards([card({ pool: [] }), card({
      key: '2026-10-06:SUNRISE', date: '2026-10-06', away: true, verdict: 'AWAY', verdictLabel: 'Not forecast',
    })]);
    expect(screen.getAllByTestId('wf-heat-sky')).toHaveLength(1);
  });

  it('adds a clause to the accessible sentence, and none when there is no sky', async () => {
    await renderCards([card({ pool: poolOf(...repeat('CLEAR', 9), 'CLOUDY') })]);
    expect(nameOf()).toContain('clear sky at 9 in 10 places');
    cleanup();
    await renderCards([card({ pool: poolOf(null, null) })]);
    expect(nameOf()).not.toMatch(/ sky at /);
  });

  it('says a wet sky without the word "sky"', async () => {
    await renderCards([card({ pool: poolOf('RAIN', 'RAIN', 'CLOUDY'), verdict: 'MAYBE' })]);
    expect(nameOf()).toContain('rain at 2 of 3 places');
  });
});

describe('the named pick\'s own symbol', () => {
  it('draws before the pick\'s name, and its word joins the sentence', async () => {
    const pool = poolOf('MIST', 'CLEAR', 'CLEAR');
    await renderCards([card({ pool, bestReach: pool[0] })]);
    const best = screen.getByTestId('wf-heat-best');
    expect(best.querySelector('svg')).toHaveAttribute('data-sky', 'MIST');
    expect(best.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(nameOf()).toContain('mist at the best place');
  });

  it('is not drawn when the pick has no sky', async () => {
    const pool = poolOf(null, 'CLEAR');
    await renderCards([card({ pool, bestReach: pool[0] })]);
    expect(screen.getByTestId('wf-heat-best').querySelector('svg')).toBeNull();
    expect(nameOf()).not.toContain('at the best place');
  });

  it('is not drawn when the card says no clear pick (withheld) or there is no pick at all', async () => {
    const pool = poolOf('CLEAR', 'CLEAR');
    await renderCards([card({ pool, bestReach: null, bestReachWithheld: true })]);
    expect(screen.getByTestId('wf-heat-best').querySelector('svg')).toBeNull();
    expect(nameOf()).not.toContain('at the best place');
  });
});

describe('the clear-morning line', () => {
  it('closes a rated Poor card over clear, dry places, in the card\'s own words', async () => {
    await renderCards([card({ pool: poolOf(...repeat('CLEAR', 9), 'MOSTLY_CLEAR') })]);
    const line = screen.getByTestId('wf-heat-clear-line');
    expect(line).toHaveTextContent(LINE_MORNING);
    expect(line).toHaveAttribute('aria-hidden', 'true');
    expect(nameOf()).toContain(LINE_MORNING);
  });

  it('says evening on a sunset card', async () => {
    await renderCards([card({
      key: `${TODAY}:SUNSET`, targetType: 'SUNSET', sunrise: false, pool: poolOf(...repeat('CLEAR', 10)),
    })]);
    expect(screen.getByTestId('wf-heat-clear-line')).toHaveTextContent(LINE_EVENING);
  });

  it.each([
    ['a Maybe card', { verdict: 'MAYBE', verdictLabel: 'Maybe' }, repeat('CLEAR', 10)],
    ['a card with one wet place', {}, [...repeat('CLEAR', 9), 'DRIZZLE']],
    ['a blanked stand-down', { blankedReason: 'STOOD_DOWN', verdictMean: null }, repeat('CLEAR', 10)],
    ['a partly cloudy pool', {}, repeat('PARTLY_CLOUDY', 10)],
    ['a pool with no sky', {}, repeat(null, 10)],
  ])('is absent on %s', async (_name, over, skies) => {
    await renderCards([card({ ...over, pool: poolOf(...skies) })]);
    expect(screen.queryByTestId('wf-heat-clear-line')).toBeNull();
    expect(nameOf()).not.toContain('lovely clear');
  });
});
