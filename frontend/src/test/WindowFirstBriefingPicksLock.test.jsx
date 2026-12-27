import { auth } from './briefingProviderMocks.js';
import {
  resetProviderApi, latest, renderProvider,
} from './briefingProviderFixtures.jsx';
import { getDailyBriefing } from '../api/briefingApi.js';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, act, screen } from '@testing-library/react';
import MapWindowPanel from '../components/map/MapWindowPanel.jsx';
import MapRegionPanel from '../components/map/MapRegionPanel.jsx';
import WindowControl from '../components/map/WindowControl.jsx';

/**
 * The best-bets lock (docs/engineering/pro-features-gate-plan.md §3, §7.1, P1).
 *
 * <p><b>What breaks if these fail:</b> a Lite reader is shown "Best bet" / "Also good" on the Plan
 * matrix or the Map's pill and panels, because the one place the
 * pick is derived (`buildWindowCards`) no longer honours the lock, or because a Pro reader loses the
 * pick it should see. The payload here STILL carries the pick (the state before P2 ships), so passing
 * proves the client lock on its own.
 */

const TODAY = '2026-08-04';
const NOON_ISH = new Date('2026-08-04T09:00:00Z');

function briefingWithPick() {
  const slot = {
    locationId: 7,
    locationName: 'Bamburgh',
    solarEventTime: `${TODAY}T20:11:00`,
    claudeRating: 4,
  };
  return {
    generatedAt: `${TODAY}T12:00:00`,
    days: [{
      date: TODAY,
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{
          regionName: 'Northumberland',
          displayVerdict: 'WORTH_IT',
          verdict: 'GO',
          summary: 'clear at 3 of 7',
          slots: [slot],
        }],
        unregioned: [],
        window: {
          verdict: 'WORTH_IT',
          badges: [],
          eventTime: `${TODAY}T20:11:00`,
          pick: {
            kind: 'BEST',
            regionName: 'Northumberland',
            headline: 'Go here',
            detail: 'Open sky.',
            locationName: 'Bamburgh',
            locationId: 7,
          },
        },
      }],
      peak: null,
    }],
    renderedEvents: [{ date: TODAY, targetType: 'SUNSET' }],
  };
}

function resetMocks() {
  localStorage.clear();
  latest.current = null;
  resetProviderApi();
  getDailyBriefing.mockResolvedValue(briefingWithPick());
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOON_ISH);
}

async function mount(role) {
  auth.role = role;
  renderProvider();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
}

describe('WindowFirstBriefingProvider — the best-bets lock', () => {
  beforeEach(resetMocks);

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it.each(['LITE_USER', null, 'SOMETHING_NEW'])(
    'locks the picks for %s (fail closed) even though the payload still carries one', async (role) => {
      await mount(role);

      expect(latest.current.picksLocked).toBe(true);
      expect(latest.current.windowCards).toHaveLength(1);
      expect(latest.current.windowCards[0].pick).toBeNull();
      const [strip] = latest.current.heatStripCards;
      expect(strip.pickKind).toBeNull();
      expect(strip.pickRegion).toBeNull();
    },
  );

  it.each(['PRO_USER', 'ADMIN'])('leaves the pick untouched for %s', async (role) => {
    await mount(role);

    expect(latest.current.picksLocked).toBe(false);
    expect(latest.current.windowCards[0].pick).toMatchObject({
      kind: 'best', regionName: 'Northumberland', locationName: 'Bamburgh',
    });
    const [strip] = latest.current.heatStripCards;
    expect(strip.pickKind).toBe('best');
    expect(strip.pickRegion).toBe('Northumberland');
  });
});

describe('the pick surfaces, fed a Lite reader\'s cards', () => {
  let strip;

  beforeEach(async () => {
    resetMocks();
    await mount('LITE_USER');
    [strip] = latest.current.heatStripCards;
    cleanup();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('draws no medallion on the Map window panel header', () => {
    const row = {
      id: `solar:${TODAY}:SUNSET`,
      kind: 'solar',
      eventType: 'SUNSET',
      label: 'Tonight sunset',
      dayLabel: 'Tonight',
      time: '20:11',
      confidence: 'medium',
      pickKind: strip.pickKind,
      pickRegion: strip.pickRegion,
    };
    render(
      <MapWindowPanel
        row={row}
        verdict={{ tier: 'WORTH_IT' }}
        note=""
        rows={[]}
        onClose={vi.fn()}
        onSelectRegion={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('wf-win-panel-pick')).toBeNull();
  });

  it('draws no medallion on the Map region panel header', () => {
    const row = {
      id: `solar:${TODAY}:SUNSET`,
      kind: 'solar',
      eventType: 'SUNSET',
      label: 'Tonight sunset',
      time: '20:11',
      pickKind: strip.pickKind,
      pickRegion: strip.pickRegion,
    };
    const region = {
      name: 'Northumberland',
      tier: 'WORTH_IT',
      verdictLabel: 'Worth it',
      meanRating: 4,
      bestRating: 4,
      driveLabel: null,
      placeCount: 1,
      atFourPlus: 1,
    };
    render(
      <MapRegionPanel
        row={row}
        region={region}
        locations={[]}
        onBack={vi.fn()}
        onClose={vi.fn()}
        onZoomToRegion={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('wf-reg-panel-pick')).toBeNull();
  });

  it('draws no medallion on the Map pill or in its menu rows', () => {
    const events = [{
      id: `solar:${TODAY}:SUNSET`,
      kind: 'solar',
      eventType: 'SUNSET',
      date: TODAY,
      label: 'Tonight',
      time: '20:11',
      bestRating: 4,
      scored: true,
      badges: [],
      pickKind: strip.pickKind,
      pickRegion: strip.pickRegion,
    }];
    render(<WindowControl events={events} activeIndex={0} onSelect={vi.fn()} verdicts={new Map()} />);
    expect(screen.queryByTestId('wf-win-pick')).toBeNull();
  });
});
