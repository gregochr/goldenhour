/**
 * `MapView` — a Map tab with no solar forecast (overlay convergence C3,
 * `docs/engineering/overlay-convergence-plan.md` §3 C3).
 *
 * <p>With a REAL alert and no sunrise or sunset anywhere, the map opens on the night in progress in Night, on its
 * aurora layer. The night rows come from the served nights (`GET /api/nights`, night-nav-plan.md): the server gives a
 * night an aurora block for a live alert or a stored run, and the best on that row is the served one.
 *
 * <p>Each negative here has a control beside it that proves the night can open the map at all. And the one
 * property that must not move is pinned last: with solar windows present, their rows and the map's
 * event are exactly what they were.
 */
process.env.TZ = 'Europe/London';

import './mapViewLeafletMocks.jsx';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { STANDOUT_WORD, VERDICT_WORDS } from '../utils/verdictWords.js';

const { auroraStatusRef, roleRef, mobileRef } = vi.hoisted(() => ({
  auroraStatusRef: { current: null },
  roleRef: { current: 'ADMIN' },
  mobileRef: { current: false },
}));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: roleRef.current }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mobileRef.current }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: auroraStatusRef.current }) }));
const { stableViewline } = vi.hoisted(() => ({ stableViewline: { points: [], active: true } }));
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => ({ viewline: stableViewline }) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
  getAuroraLocations: vi.fn().mockResolvedValue([]),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/astroApi.js', () => ({
  getAstroConditions: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/settingsApi.js', () => ({}));
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../components/InfoTip.jsx', () => ({ default: () => null }));
vi.mock('../components/AuroraViewlineOverlay.jsx', () => ({
  default: ({ viewline }) => (viewline ? <div data-testid="aurora-viewline-overlay" /> : null),
}));

import { labelSpotsSeen } from './labelSpotsMocks.jsx';
import MapView from '../components/MapView.jsx';
import { getAuroraLocations, getAuroraForecastResults } from '../api/auroraApi.js';
import {
  auroraBlock, night, readyNights, NIGHTS_PENDING, switchSequence,
} from './nightFixtures.js';

/** 22:00 UK on 13 August: the night that began that evening is the night in progress. */
const NOW = '2026-08-13T21:00:00Z';
const THE_NIGHT = '2026-08-13';

let nonce = 0;
let LOC = '';

const liveScore = (stars = 5) => ({
  location: { name: LOC, lat: 55.0, lon: -1.7 }, stars, summary: 'Live: clear to the north',
});

const noSolar = () => [
  { name: LOC, lat: 55.0, lon: -1.7, forecastsByDate: new Map(), locationType: ['LANDSCAPE'] },
];
const withSolar = () => [{
  name: LOC, lat: 55.0, lon: -1.7, locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([[THE_NIGHT, {
    sunset: { rating: 4, solarEventTime: `${THE_NIGHT}T19:30:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
    sunrise: { rating: 3, solarEventTime: `${THE_NIGHT}T05:00:00`, fierySkyPotential: 60, goldenHourPotential: 50 },
  }]]),
}];

const hidesOnly = () => [{
  name: LOC, lat: 55.0, lon: -1.7, locationType: ['WILDLIFE'],
  forecastsByDate: new Map([[THE_NIGHT, {
    sunrise: null, sunset: null,
    hourly: [{ solarEventTime: `${THE_NIGHT}T09:00:00`, temperatureCelsius: 8 }],
  }]]),
}];

const REAL = { level: 'STRONG', kpIndex: 7, currentNightDate: THE_NIGHT, active: true };
const NEXT_NIGHT = '2026-08-14';

/** The served nights: tonight with an aurora block at {@code rating}, then a quiet night. */
const liveNights = (rating = 5) => readyNights([
  night(THE_NIGHT, { aurora: auroraBlock({ rating }) }), night(NEXT_NIGHT),
]);
/** The same two nights with no aurora anywhere. */
const darkNights = () => readyNights([night(THE_NIGHT), night(NEXT_NIGHT)], { stamp: 's2' });
/** The Night segment's radio. */
const nightRadio = () => screen.getAllByTestId('sun-night-option').find((b) => b.dataset.option === 'night');

async function mount(extra = {}) {
  let view;
  await act(async () => {
    view = render(
      <MapView locations={noSolar()} date={THE_NIGHT} autoEventType={null} nights={liveNights()} {...extra} />,
    );
  });
  await act(async () => { await Promise.resolve(); });
  return view;
}

/** Lets every fetch the mount started answer (all mocked, all resolved), so an ABSENT control is a verdict and not a race. */
async function settled() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => { await Promise.resolve(); });
  }
}

async function openRows() {
  fireEvent.click(await screen.findByTestId('wf-win-pill'));
  return screen.findAllByTestId('wf-win-row');
}

beforeEach(() => {
  nonce += 1;
  LOC = `Bamburgh-${nonce}`;
  localStorage.clear();
  roleRef.current = 'ADMIN';
  labelSpotsSeen.last = null;
  mobileRef.current = false;
  getAuroraLocations.mockReset().mockResolvedValue([liveScore(5)]);
  getAuroraForecastResults.mockReset().mockResolvedValue([]);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
  auroraStatusRef.current = REAL;
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('a real live alert and no solar forecast', () => {
  it('opens the map on the aurora night, in aurora mode, with the served best on the row', async () => {
    await mount();
    const pill = await screen.findByTestId('wf-win-pill');
    await waitFor(() => expect(pill).toHaveTextContent('Aurora'));
    expect(within(pill).queryByTestId('wf-win-no-match')).not.toBeInTheDocument();
    const rows = await openRows();
    // The window control holds the night row alone.
    expect(rows).toHaveLength(1);
    expect(rows[0].getAttribute('data-ev-id')).toBe(`night:${THE_NIGHT}`);
    // The served best for the night.
    expect(rows[0]).toHaveTextContent(`best ${VERDICT_WORDS.WORTH_IT}, ${STANDOUT_WORD}`);
  });

  it('marks the pill\'s Aurora chip with the alert\'s level', async () => {
    await mount();
    const pill = await screen.findByTestId('wf-win-pill');
    expect(within(pill).getByText('Aurora').closest('[data-aurora-level]'))
      .toHaveAttribute('data-aurora-level', 'strong');
  });

  it('draws the live place on the map (the field and the chips work on the live row)', async () => {
    // A roster join, so the field is offered and the label layer (the drawn places) is mounted.
    const spots = [{ name: LOC, lat: 55.0, lng: -1.7, rid: 'North East' }];
    await mount({
      heat: {
        enabled: true,
        hasHome: false,
        spots,
        areaSpots: spots,
        pointsByKey: new Map(),
        windows: [],
        areaBounds: [[54.3, -3.4], [55.7, -1.3]],
        catalogueBounds: [[54.3, -3.4], [56.4, -1.3]],
      },
    });
    await waitFor(() => expect(labelSpotsSeen.last?.map((s) => s.name)).toEqual([LOC]));
    expect(labelSpotsSeen.last[0].rating).toBe(5);
  });

  it('draws the viewline on the live night, as it does on any live aurora window', async () => {
    await mount();
    expect(await screen.findByTestId('aurora-viewline-overlay')).toBeInTheDocument();
  });

  it('on a phone the peek sheet\'s Windows section lists the live night alone', async () => {
    mobileRef.current = true;
    await mount();
    fireEvent.click(await screen.findByTestId('wf-map-peek-btn-win'));
    const rows = await screen.findAllByTestId('wf-map-peek-win-row');
    expect(rows).toHaveLength(1);
    expect(rows[0].getAttribute('data-ev-id')).toBe(`night:${THE_NIGHT}`);
  });

  it('gives the only control a name that says what it is: kind, night and best word', async () => {
    await mount();
    const pill = await screen.findByTestId('wf-win-pill');
    await waitFor(() => expect(pill).toHaveAccessibleName(new RegExp(`^Aurora, Tonight.*best ${VERDICT_WORDS.WORTH_IT}, ${STANDOUT_WORD}$`)));
  });

  it('says why both steppers are dead: there is one window', async () => {
    await mount();
    const prev = await screen.findByTestId('wf-win-prev');
    const next = screen.getByTestId('wf-win-next');
    expect(prev).toBeDisabled();
    expect(next).toBeDisabled();
    expect(prev).toHaveAccessibleDescription('Only one window');
    expect(next).toHaveAccessibleDescription('Only one window');
  });

  it('does not enter aurora when the forecast named an event of its own and no solar row exists', async () => {
    // No solar rows, but `autoEventType` SUNSET: the map stays in Sun (which has no window to show) rather
    // than being pulled into Night - the night is there to be chosen, not imposed.
    await mount({ autoEventType: 'SUNSET' });
    await settled();
    expect(nightRadio()).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByTestId('wf-win-pill')).not.toBeInTheDocument();
    expect(screen.getByTestId('wf-map-no-forecast')).toHaveTextContent('No forecast to show.');
    // Control: Night holds the live night.
    await switchSequence('night');
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('Aurora');
  });

  it('keeps a hides-only forecast out of aurora: the comfort sentence stands, a night row does not evict it', async () => {
    await mount({ locations: hidesOnly() });
    await settled();
    // Not entered: the map stays in Sun.
    expect(nightRadio()).toHaveAttribute('aria-checked', 'false');
    // `hidesOnlyForecast` tests "no SOLAR event", so the live night row does not turn it off.
    expect(screen.getByText(/Wildlife hides still carry a comfort forecast/)).toBeInTheDocument();
  });

  it('shows no night while the served nights are loading, then the served night\'s own best', async () => {
    const view = await mount({ nights: NIGHTS_PENDING });
    await settled();
    expect(screen.queryByTestId('wf-win-pill')).not.toBeInTheDocument();
    await act(async () => {
      view.rerender(<MapView locations={noSolar()} date={THE_NIGHT} autoEventType={null} nights={liveNights(3)} />);
    });
    await settled();
    const rows = await openRows();
    expect(rows).toHaveLength(1);
    // The served row states the server's best, not the live 5 the field holds.
    expect(rows[0]).not.toHaveTextContent(STANDOUT_WORD);
  });

  it('on a phone the Windows section has a heading even with no solar rows to name one', async () => {
    mobileRef.current = true;
    await mount();
    fireEvent.click(await screen.findByTestId('wf-map-peek-btn-win'));
    const section = await screen.findByTestId('wf-map-peek-windows');
    expect(within(section).getByRole('heading')).toHaveTextContent('Tonight');
  });

});

describe('where the map must NOT open on the night by itself', () => {
  it('a quiet alert (inactive) stays out of Night, though the night has an aurora block to choose', async () => {
    auroraStatusRef.current = { ...REAL, active: false, level: 'QUIET' };
    await mount();
    await settled();
    expect(nightRadio()).toHaveAttribute('aria-checked', 'false');
    await switchSequence('night');
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('Aurora');
  });

  it('a SIMULATED alert does not open the map: the simulation is isolated from every user-facing surface', async () => {
    auroraStatusRef.current = { ...REAL, simulated: true };
    await mount();
    await settled();
    expect(nightRadio()).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByTestId('wf-win-pill')).not.toBeInTheDocument();
  });

  it('a LITE account is served no aurora block, and its night is dark sky', async () => {
    roleRef.current = 'LITE_USER';
    await mount({ nights: darkNights(), interests: { nightSkyEvents: true, darkSkyNights: true } });
    await settled();
    expect(nightRadio()).toHaveAttribute('aria-checked', 'false');
    await switchSequence('night');
    expect(screen.getByTestId('wf-win-pill')).not.toHaveTextContent('Aurora');
  });

  it('the row states the served best even where the live scores say more', async () => {
    getAuroraForecastResults.mockResolvedValue([
      { locationName: LOC, stars: 3, nightStart: `${THE_NIGHT}T21:30:00` },
    ]);
    await mount({ nights: liveNights(3) });
    const rows = await openRows();
    expect(rows.filter((r) => r.getAttribute('data-ev-id') === `night:${THE_NIGHT}`)).toHaveLength(1);
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('Aurora');
    expect(rows[0]).not.toHaveTextContent(STANDOUT_WORD);
  });
});

describe('with solar windows present, nothing about them moves', () => {
  it('keeps the map on its solar event and solar rows, the night being in its own sequence', async () => {
    await mount({ locations: withSolar(), autoEventType: 'SUNSET', forecastDates: [THE_NIGHT] });
    const pill = await screen.findByTestId('wf-win-pill');
    // The map stays on the forecast's own event: it is not pulled into aurora mode.
    expect(pill).not.toHaveTextContent('Aurora');
    const ids = (await openRows()).map((r) => r.getAttribute('data-ev-id'));
    expect(ids).toEqual([`solar:${THE_NIGHT}:SUNRISE`, `solar:${THE_NIGHT}:SUNSET`]);
    // Control: the night is there in Night.
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    await switchSequence('night');
    expect((await openRows()).map((r) => r.getAttribute('data-ev-id'))).toEqual([`night:${THE_NIGHT}`]);
  });

  it('does not pull a map that has solar rows into aurora mode even when the forecast named no event', async () => {
    // `autoEventType` null removes the other guard, so only "a solar row exists" keeps the pane where it was.
    await mount({ locations: withSolar(), autoEventType: null, forecastDates: [THE_NIGHT] });
    const pill = await screen.findByTestId('wf-win-pill');
    await settled();
    expect(pill).not.toHaveTextContent('Aurora');
  });

  it('with no live alert, the Sun rows are exactly the solar rows (no night row appears)', async () => {
    auroraStatusRef.current = null;
    await mount({ locations: withSolar(), autoEventType: 'SUNSET', forecastDates: [THE_NIGHT] });
    const ids = (await openRows()).map((r) => r.getAttribute('data-ev-id'));
    expect(ids.every((id) => id.startsWith('solar:'))).toBe(true);
  });
});

describe('the live night opens the map by itself only when nothing else should', () => {
  const pillText = async () => {
    await settled();
    return screen.getByTestId('wf-win-pill').textContent;
  };

  it('leaves the reader on the dark sky a door chose over it', async () => {
    await mount({
      planHandoff: { source: 'plan', nonce: 1, night: { date: THE_NIGHT, layer: 'ASTRO' } },
    });
    await settled();
    expect(nightRadio()).toHaveAttribute('aria-checked', 'true');
    expect(await pillText()).not.toContain('Aurora');
  });

  it('stays out of Night with a stored aurora night and no real alert', async () => {
    auroraStatusRef.current = { ...REAL, level: 'QUIET', active: false };
    await mount();
    await settled();
    expect(nightRadio()).toHaveAttribute('aria-checked', 'false');
    // The stored night is there to be chosen: the absence above is a verdict.
    await switchSequence('night');
    expect((await openRows()).map((row) => row.getAttribute('data-ev-id'))).toContain(`night:${THE_NIGHT}`);
  });

  it('stays out of aurora when the field holds tonight\'s sunset, though no forecast row does', async () => {
    const spots = [{ name: LOC, lat: 55.0, lng: -1.7, rid: 'North East' }];
    await mount({
      heat: {
        enabled: true,
        hasHome: false,
        spots,
        areaSpots: spots,
        pointsByKey: new Map(),
        windows: [{
          key: `${THE_NIGHT}:SUNSET`, date: THE_NIGHT, targetType: 'SUNSET', label: 'Sunset', time: '20:30',
          bestRating: 4, conf: 1,
        }],
        areaBounds: [[54.3, -3.4], [55.7, -1.3]],
        catalogueBounds: [[54.3, -3.4], [56.4, -1.3]],
      },
    });
    expect(await pillText()).not.toContain('Aurora');
  });
});

describe('an alert ending in the render the forecast names an event', () => {
  it('lands on the forecast\'s event', async () => {
    const view = await mount();
    await waitFor(() => expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('Aurora'));
    const spots = [{ name: LOC, lat: 55.0, lng: -1.7, rid: 'North East' }];
    const solar = (targetType) => ({
      key: `${THE_NIGHT}:${targetType}`, date: THE_NIGHT, targetType, label: targetType, time: '20:30',
      bestRating: 4, conf: 1,
    });
    auroraStatusRef.current = { ...REAL, level: 'QUIET', active: false };
    await act(async () => {
      view.rerender(<MapView
        locations={noSolar()}
        date={THE_NIGHT}
        autoEventType="SUNRISE"
        nights={darkNights()}
        heat={{
          enabled: true,
          hasHome: false,
          spots,
          areaSpots: spots,
          pointsByKey: new Map(),
          windows: [solar('SUNRISE'), solar('SUNSET')],
          areaBounds: [[54.3, -3.4], [55.7, -1.3]],
          catalogueBounds: [[54.3, -3.4], [56.4, -1.3]],
        }}
      />);
    });
    await settled();
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('Sunrise');
  });
});
