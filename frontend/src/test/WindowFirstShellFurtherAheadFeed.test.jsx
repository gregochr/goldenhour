import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import * as warningsContext from '../context/WarningsContext.jsx';
import { getAlmanac } from '../api/almanacApi.js';
import { shellCtx, matrixCtx } from './askShellHarness.jsx';
import { installViewport } from './askViewport.js';
import { response, warning } from './warningsFixture.js';

/**
 * The Further ahead feed's wiring in the shell (shell-app-split-plan.md W4a, characterisation first): what the
 * polled warning set does to the almanac fetch, and what the "See the plan" door does to an open dialog. Both were
 * unpinned at the shell level before the feed's state moved into `useFurtherAheadFeed` and `useFurtherAheadShellState`.
 */
vi.mock('../api/almanacApi.js', () => ({ getAlmanac: vi.fn(), ALMANAC_DAYS: 90 }));
vi.mock('../api/areasApi.js', () => ({
  fetchAreaDirectory: vi.fn().mockResolvedValue([]),
  fetchAreaOutlook: vi.fn().mockResolvedValue([]),
}));

const TODAY = '2026-10-05';
const PLAN_ENTRY = {
  id: 'meteor:2026-12-01',
  type: 'meteor',
  startDate: '2026-12-01',
  endDate: '2027-02-28',
  kind: 'ALMANAC',
  family: 'night-sky',
  title: 'Perseids',
  superlative: null,
  metric: null,
  prose: null,
  facts: [],
  threshold: null,
  coincidence: [],
  action: { label: 'See the plan for 1 Dec →', kind: 'plan', date: '2026-12-01' },
};
const FEED = { builtFor: TODAY, bands: null, counts: null, conditions: [], entries: [PLAN_ENTRY] };

const WIND = warning();
const RAIN = warning({ warningId: 'w-amber-rain', level: 'AMBER' });

const mount = () => {
  installViewport(1280);
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(shellCtx({ ...matrixCtx(), regions: [] }));
  const ui = () => (
    <WindowFirstShell
      onOpenSettings={vi.fn()}
      onSignOut={vi.fn()}
      onShowOnMap={vi.fn()}
      locations={[]}
    />
  );
  const view = render(ui());
  return { rerenderShell: () => view.rerender(ui()) };
};

const settle = () => act(async () => { await Promise.resolve(); });

beforeEach(() => {
  getAlmanac.mockReset();
  getAlmanac.mockResolvedValue(FEED);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  delete Element.prototype.scrollIntoView;
  cleanup();
  vi.restoreAllMocks();
});

describe('WindowFirstShell: the polled warning set keys the almanac fetch', () => {
  it('refetches once when a warning is added, and again when one is raised, and not for the same set', async () => {
    const useWarnings = vi.spyOn(warningsContext, 'useWarnings').mockReturnValue(response([WIND]));
    const { rerenderShell } = mount();
    await settle();
    expect(getAlmanac).toHaveBeenCalledTimes(1);

    rerenderShell();
    await settle();
    expect(getAlmanac).toHaveBeenCalledTimes(1);

    useWarnings.mockReturnValue(response([WIND, RAIN]));
    rerenderShell();
    await settle();
    expect(getAlmanac).toHaveBeenCalledTimes(2);

    useWarnings.mockReturnValue(response([WIND, { ...RAIN, level: 'RED' }]));
    rerenderShell();
    await settle();
    expect(getAlmanac).toHaveBeenCalledTimes(3);
  });

  it('never refetches for a warning set the flag-off feature serves as empty', async () => {
    const useWarnings = vi.spyOn(warningsContext, 'useWarnings').mockReturnValue(response([]));
    const { rerenderShell } = mount();
    await settle();
    useWarnings.mockReturnValue(response([WIND], { enabled: false }));
    rerenderShell();
    await settle();
    expect(getAlmanac).toHaveBeenCalledTimes(1);
  });
});

describe('WindowFirstShell: the See the plan door takes the dialogs down', () => {
  it('closes an open Find panel and lands on This week\'s heading', async () => {
    mount();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^Find a place, region or day/ }));
    expect(await screen.findByTestId('plan-search-panel')).toBeInTheDocument();
    // Find is a modal: the Further ahead row behind it is inert to a pointer but reachable to the test through the DOM.
    fireEvent.click(await screen.findByRole('button', { name: /Perseids/, current: true }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /See the plan for 1 Dec/ })); });
    expect(screen.queryByTestId('plan-search-panel')).toBeNull();
    expect(screen.getByRole('heading', { name: /^This week/ })).toHaveFocus();
  });
});
