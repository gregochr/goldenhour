/**
 * Fell F5h: the desktop list + detail for the entries that carry more than prose: a Met Office warning (its chip and
 * attribution stay drawn closed in the list, the full text opens in the detail), the Lite sub-regions door, and the
 * Watch control in the detail (which pins the selection so the default cannot jump away).
 */
import React from 'react';
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen, within,
} from '@testing-library/react';

vi.mock('../api/warningsApi.js', () => ({ getWarnings: vi.fn() }));
vi.mock('../api/areasApi.js', () => ({ fetchAreaDirectory: vi.fn(), fetchAreaOutlook: vi.fn() }));
vi.mock('../api/favouritesApi.js', () => ({ fetchFavourites: vi.fn(), setFavourite: vi.fn() }));
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn(), saveSubRegions: vi.fn() }));
vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

let mockBriefing = {};
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({
  useWindowFirstBriefing: () => mockBriefing,
}));

import { getWarnings } from '../api/warningsApi.js';
import { getSubRegions } from '../api/subRegionApi.js';
import { WarningsProvider } from '../context/WarningsContext.jsx';
import { SubRegionStatusProvider } from '../context/SubRegionStatusContext.jsx';
import FurtherAhead from '../components/FurtherAhead.jsx';
import { response, warning } from './warningsFixture.js';
import { OPEN } from './subRegionFixtures.js';
import { withFavourites } from './favouritesKit.jsx';

const TODAY = '2026-08-14';
const originalMatchMedia = globalThis.matchMedia;

const wireWarning = () => ({
  id: 'weather-warning:w-yellow-wind',
  type: 'weather-warning',
  family: 'warning',
  kind: 'FORECAST',
  startDate: '2026-08-15',
  endDate: '2026-08-20',
  enteredWindow: TODAY,
  title: 'Yellow warning of wind',
  detail: 'Strong winds',
  facts: [],
  interim: true,
  meta: { warningId: 'w-yellow-wind', level: 'YELLOW' },
  action: { label: 'See the plan for 2026-08-15 →', kind: 'plan', date: '2026-08-15' },
});

const coastal = (id, start) => ({
  id,
  type: 'spring-tide',
  startDate: start,
  endDate: start,
  kind: 'ALMANAC',
  family: 'coastal',
  title: `Tide ${id}`,
  superlative: null,
  metric: null,
  prose: 'A big tide.',
  facts: [],
  threshold: null,
  action: { label: 'Show coastal spots →', kind: 'coastal-spots', date: start },
});

const POLLED = warning({
  warningId: 'w-yellow-wind',
  headline: 'Strong winds across the north',
  validFrom: '2026-08-15T06:00:00Z',
  validTo: '2026-08-20T18:00:00Z',
  whatToExpect: ['Large waves are likely'],
  whatShouldIDo: 'Avoid exposed coasts.',
  furtherDetails: 'Winds ease on Thursday.',
});

function mount(entries, { onGoToPlan = vi.fn(), locations = undefined } = {}) {
  return render(withFavourites(
    <WarningsProvider>
      <SubRegionStatusProvider enabled={Array.isArray(mockBriefing.allowedLocationIds)} onOpen={vi.fn()}>
        <FurtherAhead
          id="p"
          headingId="further-ahead-h"
          status="ready"
          events={{ entries, counts: { fixed: entries.length, forecast: 0, byFamily: {} } }}
          todayStr={TODAY}
          onRetry={vi.fn()}
          onGoToPlan={onGoToPlan}
          onShowOnMap={vi.fn()}
          onMarkSeen={vi.fn()}
          locations={locations}
        />
      </SubRegionStatusProvider>
    </WarningsProvider>,
  ));
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  mockBriefing = { tideLocked: false, allowedLocationIds: null };
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-08-14T13:00:00Z'));
  getWarnings.mockReset();
  getWarnings.mockResolvedValue(response([POLLED]));
  getSubRegions.mockResolvedValue(OPEN);
  globalThis.matchMedia = (query) => ({
    matches: query === '(min-width: 1024px)', media: query, addEventListener() {}, removeEventListener() {},
  });
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  globalThis.matchMedia = originalMatchMedia;
});

describe('a warning on the desktop layout', () => {
  it('keeps its chip and attribution under the list row and opens the full text in the detail', async () => {
    const onGoToPlan = vi.fn();
    mount([coastal('c1', '2026-08-14'), wireWarning()], { onGoToPlan });
    await act(async () => {});
    const listRow = document.querySelector('[data-entry-id="weather-warning:w-yellow-wind"]');
    expect(within(listRow).getByTestId('warning-chip')).toBeInTheDocument();
    expect(within(listRow).getByTestId('warning-attribution')).toBeInTheDocument();
    expect(within(listRow).queryByTestId('window-warning-headline')).toBeNull();

    fireEvent.click(within(listRow).getByTestId('coming-up-row'));
    const detail = screen.getByRole('region', { name: 'Yellow warning of wind' });
    expect(within(detail).getByTestId('window-warning-headline')).toHaveTextContent('Strong winds across the north');
    expect(within(detail).getByTestId('window-warning-advice')).toHaveTextContent('Avoid exposed coasts.');
    fireEvent.click(within(detail).getByTestId('coming-up-warning-plan-door'));
    expect(onGoToPlan).toHaveBeenCalledWith('2026-08-15');
  });
});

describe('the Lite sub-regions door on the desktop layout', () => {
  const LOCATIONS = [{ id: 3, name: 'Malham', locationType: ['LANDSCAPE'], bortleClass: 4 }];

  it('stays under the list row with its line, and the detail carries the line too', async () => {
    mockBriefing = { tideLocked: false, allowedLocationIds: [3] };
    mount([coastal('c1', '2026-08-15')], { locations: LOCATIONS });
    await act(async () => {});
    const listRow = document.querySelector('[data-entry-id="c1"]');
    expect(within(listRow).getByTestId('coming-up-subregion-door')).toBeInTheDocument();
    const detail = screen.getByTestId('further-ahead-detail');
    expect(within(detail).getByTestId('coming-up-outside-line')).toHaveTextContent(/None of your sub-regions are on the coast/);
  });
});

describe('Watch this date in the detail', () => {
  it('pins the entry as the reader\'s pick before the default can move', async () => {
    mount([coastal('c1', '2026-08-15'), coastal('c2', '2026-08-18')]);
    await act(async () => {});
    fireEvent.click(document.querySelector('[data-entry-id="c2"] [data-testid="coming-up-row"]'));
    const detail = screen.getByRole('region', { name: 'Tide c2' });
    const toggle = within(detail).getByTestId('coming-up-watch-toggle');
    await act(async () => { fireEvent.click(toggle); });
    expect(screen.getByRole('region', { name: 'Tide c2' })).toBeInTheDocument();
    expect(document.querySelector('[data-entry-id="c2"]')).toHaveAttribute('data-selected', 'true');
  });
});
