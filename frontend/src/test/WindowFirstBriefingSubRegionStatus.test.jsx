import { auth } from './briefingProviderMocks.js';
import {
  resetProviderApi, COAST_LOCATIONS, northEastBody,
} from './briefingProviderFixtures.jsx';
import { getDailyBriefing } from '../api/briefingApi.js';
import { getAllEvaluationScores } from '../api/briefingEvaluationApi.js';
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { WindowFirstBriefingProvider, useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { getSubRegions } from '../api/subRegionApi.js';
import { useSubRegionStatus } from '../context/SubRegionStatusContext.jsx';
import { OPEN } from './subRegionFixtures.js';

/**
 * The briefing provider's S4 status read (sub-regions-plan §11 S5a-3, decision 9): made only while the served body is
 * shaped (`allowedLocationIds` an array), read again when `subRegionsVersion` moves, and handed the app's opener for
 * Settings. The role is never consulted.
 */

vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn(), saveSubRegions: vi.fn() }));

const NOON = new Date('2026-08-04T09:00:00Z');
const TODAY = '2026-08-04';

/** Every context value the probe saw; the last one is the settled state. */
const onValue = vi.fn();

const onStatus = vi.fn();
function Probe() {
  onValue(useWindowFirstBriefing());
  onStatus(useSubRegionStatus());
  return null;
}

async function mountWith(briefing, props = {}) {
  getDailyBriefing.mockResolvedValue(briefing);
  getAllEvaluationScores.mockResolvedValue([]);
  let view;
  await act(async () => {
    view = render(<WindowFirstBriefingProvider locations={COAST_LOCATIONS} {...props}><Probe /></WindowFirstBriefingProvider>);
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  return view;
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  vi.setSystemTime(NOON);
  localStorage.clear();
  onValue.mockClear();
  onStatus.mockClear();
  getSubRegions.mockReset().mockResolvedValue(OPEN);
  auth.role = 'LITE_USER';
  resetProviderApi();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});

const lastStatus = () => onStatus.mock.calls.at(-1)[0];

describe('WindowFirstBriefingProvider — the shared S4 status read', () => {
  it('reads the status when the served body is shaped, and publishes it', async () => {
    await mountWith(northEastBody(TODAY, { allowedLocationIds: [7] }));

    expect(getSubRegions).toHaveBeenCalledTimes(1);
    expect(lastStatus().state).toEqual(OPEN);
  });

  it('reads once more for a reader with no pick (an empty list is shaped)', async () => {
    await mountWith(northEastBody(TODAY, { allowedLocationIds: [] }));

    expect(getSubRegions).toHaveBeenCalledTimes(1);
  });

  it.each(['LITE_USER', 'PRO_USER', 'ADMIN'])('%s: reads nothing for a body that is not shaped', async (role) => {
    auth.role = role;
    await mountWith(northEastBody(TODAY));

    expect(getSubRegions).not.toHaveBeenCalled();
    expect(lastStatus().state).toBeNull();
  });

  it('reads again when subRegionsVersion moves, and not before', async () => {
    const view = await mountWith(northEastBody(TODAY, { allowedLocationIds: [7] }), { subRegionsVersion: 0 });
    expect(getSubRegions).toHaveBeenCalledTimes(1);

    await act(async () => {
      view.rerender(
        <WindowFirstBriefingProvider locations={COAST_LOCATIONS} subRegionsVersion={1}><Probe /></WindowFirstBriefingProvider>,
      );
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    expect(getSubRegions).toHaveBeenCalledTimes(2);
  });

  it('hands on the opener the app gave it', async () => {
    const onOpenSubRegions = vi.fn();
    await mountWith(northEastBody(TODAY, { allowedLocationIds: [7] }), { onOpenSubRegions });

    lastStatus().openSubRegions();

    expect(onOpenSubRegions).toHaveBeenCalledTimes(1);
  });

  it('has no opener when the app gave none', async () => {
    await mountWith(northEastBody(TODAY, { allowedLocationIds: [7] }));

    expect(lastStatus().openSubRegions).toBeNull();
  });
});
