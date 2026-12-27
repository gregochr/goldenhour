/** What the shell tells the plan (plan-a-shoot-plan.md §4): its page must not open over Operations. */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import useShellTripPlan from '../hooks/useShellTripPlan.jsx';
import { shellContext, tonightCard } from './shellContextFixtures.js';
// The page is lazy in the app (TripPlanLazy.test.jsx tests that); here it is there at once.
vi.mock('../components/shell/shellChunks.js', async (original) => ({
  ...await original(),
  TripPlanPage: (await import('../components/plan/TripPlanPage.jsx')).default,
  warmTripPlanPage: () => {},
}));

vi.mock('../api/almanacApi.js', () => ({ getAlmanac: vi.fn(() => Promise.resolve(null)), ALMANAC_DAYS: 90 }));
vi.mock('../hooks/useShellTripPlan.jsx', () => ({
  default: vi.fn(() => ({ strip: null, mapStrip: null, page: null })),
}));

const TODAY = '2026-08-08';

beforeEach(() => {
  localStorage.clear();
  window.matchMedia = (query) => ({
    matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false,
  });
  vi.spyOn(briefingContext, 'useWindowFirstBriefing')
    .mockReturnValue(shellContext({}, { today: TODAY, cards: [tonightCard(TODAY)] }));
});
afterEach(() => vi.restoreAllMocks());

const told = async (props) => {
  useShellTripPlan.mockClear();
  await act(async () => {
    render(<WindowFirstShell onOpenSettings={vi.fn()} onSignOut={vi.fn()} onOpenMapTab={vi.fn()} locations={[]} {...props} />);
  });
  return useShellTripPlan.mock.lastCall[0].operationsShown;
};

describe('WindowFirstShell and the plan', () => {
  it('says Operations is showing while it covers the screen', async () => {
    expect(await told({ operationsOpen: true, operationsPane: <p>ops</p> })).toBe(true);
  });

  it('says it is not for a reader on the screen', async () => {
    expect(await told({ operationsPane: <p>ops</p> })).toBe(false);
  });
});
