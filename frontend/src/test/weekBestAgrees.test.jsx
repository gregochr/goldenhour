/**
 * One best place per window: the This week line and the card for the same window name the same place, from the same
 * served card (the strip card carries no place from the forecast's pick, only its region).
 */
import React from 'react';
import {
  describe, it, expect, afterEach, vi,
} from 'vitest';
import {
  act, cleanup, render, screen,
} from '@testing-library/react';
import ThisWeekBar from '../components/shell/ThisWeekBar.jsx';
import WindowFirstHeatStrip from '../components/WindowFirstHeatStrip.jsx';
import { weekBestOf } from '../utils/weekBest.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);
vi.mock('../utils/heatField.js', async (importOriginal) => ({
  ...(await importOriginal()),
  load: vi.fn(() => Promise.resolve({ type: 'FeatureCollection', features: [] })),
  land: vi.fn(() => ({ type: 'FeatureCollection', features: [] })),
  drawGeo: vi.fn(() => null),
}));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn(() => false) }));

const TODAY = '2026-12-30';
const REGION = 'North York Moors & Coast';
const HASTY = {
  key: '3', locationId: 3, locationName: 'Hasty Bank', regionName: REGION, rating: 4, driveMinutes: 40,
  solarEventTime: `${TODAY}T15:48:00`,
};
const card = (over = {}) => ({
  key: `${TODAY}:SUNSET`,
  date: TODAY,
  targetType: 'SUNSET',
  dow: 'Wed',
  sunrise: false,
  label: 'Tonight sunset',
  time: '15:48',
  verdict: 'MAYBE',
  verdictLabel: 'Maybe',
  bestRating: 5,
  pickKind: 'best',
  // The forecast's own pick region differs from the region of the card's best place.
  pickRegion: 'Northumberland & Tyneside',
  away: false,
  confidence: 'high',
  pool: [HASTY],
  reachMeasured: true,
  bestReach: HASTY,
  badges: [],
  ...over,
});

const spots = [{
  id: 3, name: 'Hasty Bank', lat: 54.4, lng: -1.1, regionName: REGION, rid: REGION, skySubject: true, scores: [4],
}];

let originalGetContext;
afterEach(() => {
  cleanup();
  if (originalGetContext) HTMLCanvasElement.prototype.getContext = originalGetContext;
});

async function renderBoth(c) {
  originalGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = () => ({});
  const best = weekBestOf([c], null, TODAY);
  await act(async () => {
    render(
      <>
        <ThisWeekBar
          isMobile={false}
          weekBest={best}
          openWeekBest={() => {}}
          openFurtherAhead={() => {}}
          watchingCount={0}
        />
        <WindowFirstHeatStrip
          cards={[c]}
          pointSets={new Map([[c.key, [{ id: 3, name: 'Hasty Bank', lat: 54.4, lng: -1.1, rid: REGION, r: [4] }]]])}
          spots={spots}
          todayStr={TODAY}
          bestWindow={{ date: c.date, eventType: c.targetType }}
          onOpenWindow={() => {}}
        />
      </>,
    );
  });
}

const line = () => screen.getByTestId('this-week-best').textContent.replace(/\s+/g, ' ');
const place = () => screen.getByTestId('wf-heat-best').textContent.replace(/\s+/g, ' ');

describe('the This week line and its card name one place', () => {
  it('both say Hasty Bank, with no rating', async () => {
    await renderBoth(card());
    expect(line()).toContain('Best: tonight sunset · Hasty Bank');
    expect(place()).toContain('Best: Hasty Bank');
    expect(screen.getByTestId('wf-heat-card-button')).toHaveAccessibleName(/best place Hasty Bank/);
    const shown = `${line()} ${place()} ${screen.getByTestId('wf-heat-card-button').textContent}`;
    expect(shown).not.toMatch(/★|\bstars?\b/);
  });

  it('a Maybe best keeps its quiet "Best this week", with the grey ring and no amber one', async () => {
    await renderBoth(card());
    expect(screen.getByTestId('wf-heat-legend')).toHaveAttribute('data-best-week', 'quiet');
    expect(screen.getByTestId('wf-heat-card')).not.toHaveClass('wf-hc-bestweek');
    expect(screen.getByTestId('wf-heat-card')).toHaveClass('wf-hc-bestquiet');
    expect(screen.getByTestId('wf-heat-card-button')).toHaveAccessibleName(/^Best this week, /);
  });

  it('a Worth it best wears the ring', async () => {
    await renderBoth(card({ verdict: 'WORTH_IT', verdictLabel: 'Worth it' }));
    expect(screen.getByTestId('wf-heat-card')).toHaveClass('wf-hc-bestweek');
    expect(screen.getByTestId('wf-heat-card')).not.toHaveClass('wf-hc-bestquiet');
  });

  it('names no place in either where nothing is in reach', async () => {
    await renderBoth(card({ bestReach: null, pool: [], reachLimitMinutes: 45, reachTotal: 3 }));
    expect(line()).toContain('Best: tonight sunset · Northumberland & Tyneside, Maybe');
    expect(place()).toContain('nothing in reach');
  });

  it('names no place in either where the pick was withheld', async () => {
    await renderBoth(card({ bestReach: null, bestReachWithheld: true }));
    expect(line()).toContain('Northumberland & Tyneside, Maybe');
    expect(line()).not.toContain('★');
    expect(place()).toContain('no clear pick');
  });
});
