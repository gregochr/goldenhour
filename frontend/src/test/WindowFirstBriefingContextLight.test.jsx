/**
 * The provider chooses the base light once, where the cards are built (ux-findings-plan.md F1).
 *
 * <p>What breaks if these fail: home's minute prints under an away origin whose light is loading or has failed; a base
 * is asked for twice; the strip's thumbnails and the cards disagree.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  cleanup, render, screen, act, fireEvent,
} from '@testing-library/react';
import { WindowFirstBriefingProvider, useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { getDailyBriefing } from '../api/briefingApi.js';
import { fetchTravelDayRanges } from '../api/travelDayApi.js';
import { getAllEvaluationScores } from '../api/briefingEvaluationApi.js';
import { getReach, getSettings } from '../api/settingsApi.js';
import { fetchRegions, fetchRegionDriveTimes } from '../api/regionApi.js';
import { getTodaysLight } from '../api/lightApi.js';
import { clearSwrCache } from '../utils/swrCache.js';

vi.mock('../api/briefingApi.js', () => ({ getDailyBriefing: vi.fn() }));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn() }));
vi.mock('../api/briefingEvaluationApi.js', () => ({ getAllEvaluationScores: vi.fn() }));
vi.mock('../api/settingsApi.js', () => ({ getReach: vi.fn(), getSettings: vi.fn() }));
vi.mock('../api/regionApi.js', () => ({ fetchRegions: vi.fn(), fetchRegionDriveTimes: vi.fn() }));
vi.mock('../api/lightApi.js', () => ({ getTodaysLight: vi.fn() }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));

const NOW = new Date('2026-01-15T05:00:00Z');
const TODAY = '2026-01-15';
const SERVED = `${TODAY}T08:18:00`;
const REGION = {
  id: 3, name: 'The Lake District', enabled: true, baseName: 'Keswick', baseLat: 54.6, baseLon: -3.1,
};
const light = (sunrise) => ({ label: 'x', days: [{ date: TODAY, sunrise, sunset: '16:14' }] });
const PAYLOAD = {
  generatedAt: `${TODAY}T04:00:00`,
  renderedEvents: [{ date: TODAY, targetType: 'SUNRISE' }],
  days: [{
    date: TODAY,
    eventSummaries: [{
      targetType: 'SUNRISE',
      window: { verdict: 'WORTH_IT', badges: [], eventTime: SERVED },
      unregioned: [],
      regions: [{
        regionName: 'The Lake District',
        displayVerdict: 'WORTH_IT',
        slots: [{
          locationId: 7, locationName: 'Wastwater', solarEventTime: `${TODAY}T08:33:00`, claudeRating: 4,
        }],
      }],
    }],
  }],
};

function Probe() {
  const {
    windowCards, heatStripCards, baseLight, awayLight, setOrigin,
  } = useWindowFirstBriefing();
  return (
    <div>
      <span data-testid="card-time">{windowCards[0]?.time ?? 'none'}</span>
      <span data-testid="strip-time">{heatStripCards[0]?.time ?? 'none'}</span>
      <span data-testid="base">{`${baseLight?.light?.days?.[0]?.sunrise ?? 'none'} ${baseLight?.pending}`}</span>
      <span data-testid="away">{awayLight?.days?.[0]?.sunrise ?? 'none'}</span>
      <button type="button" data-testid="away-btn" onClick={() => setOrigin(REGION)}>away</button>
      <button type="button" data-testid="home-btn" onClick={() => setOrigin(null)}>home</button>
    </div>
  );
}

const view = (props = {}) => (
  <WindowFirstBriefingProvider locations={[]} setComingUpLastSeenAt={() => {}} {...props}>
    <Probe />
  </WindowFirstBriefingProvider>
);
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const text = (id) => screen.getByTestId(id).textContent;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  clearSwrCache();
  getDailyBriefing.mockReset().mockResolvedValue(PAYLOAD);
  fetchTravelDayRanges.mockReset().mockResolvedValue([]);
  getAllEvaluationScores.mockReset().mockResolvedValue([]);
  getReach.mockReset().mockResolvedValue([]);
  getSettings.mockReset().mockResolvedValue({});
  fetchRegions.mockReset().mockResolvedValue([REGION]);
  fetchRegionDriveTimes.mockReset().mockResolvedValue({ regions: [] });
  getTodaysLight.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the base light in the briefing provider', () => {
  it('prints home\'s time on the card and the strip, and asks for nothing while at home', async () => {
    render(view({ homeLight: light('08:28') }));
    await flush();
    expect(text('card-time')).toBe('08:28');
    expect(text('strip-time')).toBe('08:28');
    expect(getTodaysLight).not.toHaveBeenCalled();
  });

  it('is blank while home\'s light loads, then the best place\'s own time once it has failed', async () => {
    const { rerender } = render(view({ homeLight: undefined, homeLightPending: true }));
    await flush();
    expect(text('card-time')).toBe('');
    await act(async () => { rerender(view({ homeLight: undefined, homeLightPending: false })); });
    expect(text('card-time')).toBe('08:33');
    expect(text('strip-time')).toBe('08:33');
  });

  it('asks for the away base once and never prints home\'s time while it loads or after it fails', async () => {
    let fail;
    getTodaysLight.mockImplementation(() => new Promise((_resolve, reject) => { fail = reject; }));
    render(view({ homeLight: light('08:28') }));
    await flush();

    await act(async () => { fireEvent.click(screen.getByTestId('away-btn')); });
    await flush();
    expect(getTodaysLight).toHaveBeenCalledTimes(1);
    expect(getTodaysLight).toHaveBeenCalledWith(REGION.id);
    expect(text('card-time')).toBe('');
    expect(text('base')).toBe('none true');

    await act(async () => { fail(new Error('404')); });
    expect(text('base')).toBe('none false');
    expect(text('card-time')).toBe('08:33');
  });

  it('prints the away base\'s time, and going home asks for nothing more', async () => {
    getTodaysLight.mockResolvedValue(light('08:24'));
    render(view({ homeLight: light('08:28') }));
    await flush();

    await act(async () => { fireEvent.click(screen.getByTestId('away-btn')); });
    await flush();
    expect(text('away')).toBe('08:24');
    expect(text('base')).toBe('08:24 false');
    expect(text('card-time')).toBe('08:24');

    await act(async () => { fireEvent.click(screen.getByTestId('home-btn')); });
    await flush();
    expect(text('base')).toBe('08:28 false');
    expect(text('card-time')).toBe('08:28');
    expect(getTodaysLight).toHaveBeenCalledTimes(1);
  });
});
