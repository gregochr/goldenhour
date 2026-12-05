/**
 * Met Office warning entries in the Coming up pane (weather-warnings-plan.md W3b).
 *
 * <p>What breaks if these fail: a withdrawn warning lingers on the pane, the stale feed reads as an all-clear, the
 * flag-off pane prints a warning or its attribution, the entry disagrees with the polled level, the attribution or the
 * Met Office link goes missing, or a warning card becomes a rating or a map door.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('../api/warningsApi.js', () => ({ getWarnings: vi.fn() }));
vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

import { getWarnings } from '../api/warningsApi.js';
import { WarningsProvider } from '../context/WarningsContext.jsx';
import FurtherAhead from '../components/FurtherAhead.jsx';
import { ATTRIBUTION, METOFFICE_URL, response, warning } from './warningsFixture.js';
import { withFavourites } from './favouritesKit.jsx';

const TODAY = '2026-08-14';

const wireWarning = (over = {}) => ({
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
  ...over,
});

const meteor = () => ({
  id: 'meteor:2026-08-12:2026-08-12',
  type: 'meteor',
  startDate: '2026-08-14',
  endDate: '2026-08-14',
  kind: 'ALMANAC',
  family: 'night-sky',
  title: 'Perseids',
  prose: null,
  facts: [],
  action: { label: 'Show dark-sky spots →', kind: 'dark-sky-spots', date: '2026-08-14' },
});

const FEED = {
  entries: [meteor(), wireWarning()],
  counts: { fixed: 1, forecast: 1, byFamily: { 'night-sky': 1, warning: 1 } },
};

const POLLED = warning({
  warningId: 'w-yellow-wind',
  headline: 'Strong winds across the north',
  validFrom: '2026-08-15T06:00:00Z',
  validTo: '2026-08-20T18:00:00Z',
  whatToExpect: ['Large waves are likely', 'Some roads may close'],
  whatShouldIDo: 'Avoid exposed coasts.',
  furtherDetails: 'Winds ease on Thursday.',
});

/** Presses every closed row open: a warning's full text and its plan door sit in the opened panel. */
const openRows = () => {
  screen.queryAllByTestId('coming-up-row')
    .filter((row) => row.getAttribute('aria-expanded') === 'false')
    .forEach((row) => fireEvent.click(row));
};

const mount = async (served, events = FEED, props = {}, { open = true } = {}) => {
  getWarnings.mockResolvedValue(served);
  const onGoToPlan = vi.fn();
  const result = render(
    <WarningsProvider>
      <FurtherAhead
        id="p"
        headingId="further-ahead-h"
        status="ready"
        events={events}
        todayStr={TODAY}
        onRetry={vi.fn()}
        onGoToPlan={onGoToPlan}
        onShowOnMap={vi.fn()}
        {...props}
      />
    </WarningsProvider>,
  );
  await act(async () => {});
  if (open) openRows();
  return { ...result, onGoToPlan };
};

describe('Coming up warning entries', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    getWarnings.mockReset();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-08-14T13:00:00Z'));
  });
  afterEach(() => { vi.useRealTimers(); });

  const card = () => screen.getAllByTestId('coming-up-entry')
    .find((entry) => entry.querySelector('[data-testid="warning-attribution"]'));

  it('draws a confirmed warning with the shared chip, headline, validity, attribution and the Met Office link', async () => {
    await mount(response([POLLED]));
    const entry = card();

    expect(within(entry).getByTestId('coming-up-title')).toHaveTextContent('Yellow warning of wind');
    const chip = within(entry).getByTestId('warning-chip');
    expect(chip).toHaveTextContent('Yellow warning of wind');
    expect(chip).toHaveAttribute('href', METOFFICE_URL);
    expect(within(entry).getByTestId('window-warning-headline')).toHaveTextContent('Strong winds across the north');
    expect(within(entry).getByTestId('window-warning-validity')).toHaveTextContent(/Valid .* \(UK time\)/);
    expect(within(entry).getByTestId('warning-attribution')).toHaveTextContent(ATTRIBUTION);
    expect(within(entry).getByTestId('warning-source-link')).toHaveAttribute('href', METOFFICE_URL);
    // The card is neither a rating nor a map door: no stars, no day chips, not a button.
    expect(within(entry).queryByTestId('coming-up-day-chips')).toBeNull();
    expect(within(entry).getByTestId('coming-up-row').tagName).toBe('BUTTON');
    expect(within(entry).getByTestId('coming-up-row')).toHaveAttribute('aria-expanded', 'true');
    expect(within(entry).queryByTestId('coming-up-action')).toBeNull();
  });

  it('shows the warning in full when open: every expect line, advice, further details and the advice link', async () => {
    await mount(response([POLLED]));
    const entry = card();

    const lines = within(within(entry).getByTestId('window-warning-expect')).getAllByRole('listitem');
    expect(lines.map((li) => li.textContent)).toEqual(['Large waves are likely', 'Some roads may close']);
    expect(within(entry).getByTestId('window-warning-advice')).toHaveTextContent('Avoid exposed coasts.');
    expect(within(entry).getByTestId('window-warning-further')).toHaveTextContent('Winds ease on Thursday.');
    expect(within(entry).getByTestId('window-warning-advice-link')).toHaveAttribute(
      'href', 'https://www.metoffice.gov.uk/weather/warnings-and-advice/seasonal-advice',
    );
    // The chip is drawn once: the full body does not repeat it.
    expect(within(entry).getAllByTestId('warning-chip')).toHaveLength(1);
  });

  it('a closed card still carries the coloured chip, Updated, the raise note and the attribution', async () => {
    const polled = { ...POLLED, level: 'AMBER', updated: true, upgradedFrom: 'YELLOW' };
    await mount(response([polled]), FEED, {}, { open: false });
    const entry = card();

    expect(entry).toHaveAttribute('data-open', 'false');
    expect(within(entry).getByTestId('warning-chip')).toHaveAttribute('data-level', 'AMBER');
    expect(within(entry).getByTestId('warning-chip-updated')).toBeInTheDocument();
    expect(within(entry).getByTestId('coming-up-warning-raised')).toHaveTextContent('Raised from Yellow');
    expect(within(entry).getByTestId('warning-attribution')).toHaveTextContent(ATTRIBUTION);
    expect(within(entry).getByTestId('warning-source-link')).toHaveAttribute('href', METOFFICE_URL);
    // The full text and the plan door wait for the card to be opened.
    expect(within(entry).queryByTestId('window-warning-expect')).toBeNull();
    expect(within(entry).queryByTestId('coming-up-warning-plan-door')).toBeNull();
    expect(within(entry).queryByTestId('window-warning-headline')).toBeNull();
    expect(within(entry).getByTestId('coming-up-warning-panel')).toHaveAttribute('hidden');

    // Pressing the row brings the full text and the plan door.
    fireEvent.click(within(entry).getByTestId('coming-up-row'));
    expect(entry).toHaveAttribute('data-open', 'true');
    expect(within(entry).getByTestId('coming-up-warning-panel')).not.toHaveAttribute('hidden');
    expect(within(entry).getByTestId('window-warning-expect')).toBeInTheDocument();
    expect(within(entry).getByTestId('coming-up-warning-plan-door')).toBeInTheDocument();
    // The chip, the raise note and the attribution are still drawn once, not repeated by the panel.
    expect(within(entry).getAllByTestId('warning-chip')).toHaveLength(1);
    expect(within(entry).getAllByTestId('warning-attribution')).toHaveLength(1);
  });

  it('is never flagged New, even when it entered the window after the reader last looked', async () => {
    await mount(response([POLLED]), FEED, { comingUpLastSeenDate: '2026-08-01' });

    expect(within(card()).queryByTestId('coming-up-new-flag')).toBeNull();
  });

  it('opens the plan from the card when the warning reaches the scored days', async () => {
    const { onGoToPlan } = await mount(response([POLLED]));

    fireEvent.click(within(card()).getByTestId('coming-up-warning-plan-door'));

    expect(onGoToPlan).toHaveBeenCalledWith('2026-08-15');
  });

  it('has no plan door for a warning wholly beyond the scored days', async () => {
    const beyond = { entries: [wireWarning({ action: { label: 'Read it on the Met Office site →', kind: 'met-office', date: null } })], counts: null };
    await mount(response([POLLED]), beyond);

    expect(within(card()).queryByTestId('coming-up-warning-plan-door')).toBeNull();
    expect(within(card()).getByTestId('warning-chip')).toBeInTheDocument();
  });

  it('follows the polled level and the Updated flag, not the feed copy, and says when a level was raised', async () => {
    const polled = warning({
      warningId: 'w-yellow-wind', level: 'RED', updated: true, upgradedFrom: 'AMBER', headline: 'Violent winds',
      updateDescription: 'Raised after the model run.', validTo: '2026-08-20T18:00:00Z',
    });
    await mount(response([polled]));
    const entry = card();

    expect(within(entry).getByTestId('coming-up-title')).toHaveTextContent('Red warning of wind');
    expect(within(entry).getByTestId('warning-chip')).toHaveAttribute('data-level', 'RED');
    expect(within(entry).getByTestId('warning-chip-updated')).toBeInTheDocument();
    expect(within(entry).getByTestId('coming-up-warning-raised')).toHaveTextContent('Raised from Amber');
    expect(within(entry).getByTestId('window-warning-update')).toHaveTextContent('Raised after the model run.');
  });

  it('a warning the poll no longer lists (cancelled) leaves the pane and the All count', async () => {
    await mount(response([]));

    expect(screen.queryByTestId('warning-attribution')).toBeNull();
    expect(screen.getByText('Perseids')).toBeInTheDocument();
    expect(screen.getAllByTestId('coming-up-chip').map((chip) => chip.dataset.chip)).toEqual(['all', 'night-sky']);
    expect(screen.getAllByTestId('coming-up-entry')).toHaveLength(1);
  });

  it('with the feature off nothing is printed: no entry, no attribution, no stale line', async () => {
    await mount({ enabled: false, warnings: [], stale: true, lastCheckedAt: null });

    expect(screen.queryByTestId('warning-attribution')).toBeNull();
    expect(screen.queryByTestId('warning-footer')).toBeNull();
    expect(screen.queryByTestId('warning-stale')).toBeNull();
  });

  it('a refused poll prints nothing either, and never an all-clear', async () => {
    await mount(null);

    expect(screen.queryByTestId('warning-attribution')).toBeNull();
    expect(screen.queryByTestId('warning-footer')).toBeNull();
    expect(screen.queryByText(/no warnings|all clear/i)).toBeNull();
  });

  it('a stale feed prints the stale line once at the top, keeps the stored warning, and says no all-clear', async () => {
    await mount(response([POLLED], { stale: true, lastCheckedAt: '2026-08-14T12:10:00Z' }));

    const stale = screen.getAllByTestId('warning-stale');
    expect(stale).toHaveLength(1);
    expect(stale[0]).toHaveTextContent(/Last checked/);
    expect(screen.queryByTestId('warning-stale-link')).toBeNull();
    expect(screen.getAllByTestId('warning-source-link')[0]).toHaveAttribute('href', METOFFICE_URL);
    expect(card()).toBeTruthy();
    expect(screen.queryByText(/no warnings|all clear/i)).toBeNull();
  });

  it('a stale feed with no warning entry still says so, so an empty list is not read as an all-clear', async () => {
    await mount(response([], { stale: true, lastCheckedAt: null }), { entries: [meteor()], counts: null });

    expect(screen.getByTestId('warning-stale')).toHaveTextContent('Not checked yet. These may be out of date.');
    expect(screen.getAllByTestId('coming-up-entry')).toHaveLength(1);
  });

  it('a fresh feed with nothing to show prints no warning text at all', async () => {
    await mount(response([]), { entries: [meteor()], counts: null });

    expect(screen.queryByTestId('warning-footer')).toBeNull();
    expect(screen.queryByText(/warning/i)).toBeNull();
  });

  it('an expired polled warning does not linger even if the poll still lists it', async () => {
    await mount(response([warning({ warningId: 'w-yellow-wind', validTo: '2026-08-14T12:00:00Z' })]));

    expect(screen.queryByTestId('warning-attribution')).toBeNull();
  });

  it('while loading nothing about warnings is printed', async () => {
    await mount(response([POLLED]), null, { status: 'loading' });

    expect(screen.queryByTestId('warning-footer')).toBeNull();
    expect(screen.queryByTestId('warning-attribution')).toBeNull();
  });

  it('a stale line is not printed over an errored feed', async () => {
    await mount(response([], { stale: true }), null, { status: 'error' });

    expect(screen.queryByTestId('warning-stale')).toBeNull();
  });

  it('names where the warning applies through the roster Further ahead was given, and names no open place', async () => {
    const served = warning({
      warningId: 'w-yellow-wind',
      headline: 'Strong winds',
      validFrom: '2026-08-15T06:00:00Z',
      validTo: '2026-08-20T18:00:00Z',
      locationIds: [7, 8],
      regions: [{ id: 1, name: 'Northumberland', placeCount: 2 }],
      affectedAreaNames: ['North East England'],
    });
    await mount(response([served]), FEED, { locations: [{ id: 7, name: 'Tynemouth' }, { id: 8, name: 'Bamburgh' }] });
    const entry = card();
    expect(within(entry).getByTestId('window-warning-regions')).toHaveTextContent(/Northumberland\s*2 places/);
    expect(within(entry).getByTestId('window-warning-areas')).toHaveTextContent('Met Office areas: North East England.');
    // No open place on this surface.
    expect(within(entry).queryByTestId('window-warning-includes')).toBeNull();
  });

  it('names the reader\'s own covered bookmarks in the Includes line', async () => {
    const served = warning({
      warningId: 'w-yellow-wind',
      headline: 'Strong winds',
      validFrom: '2026-08-15T06:00:00Z',
      validTo: '2026-08-20T18:00:00Z',
      locationIds: [7, 8],
      regions: [{ id: 1, name: 'Northumberland', placeCount: 2 }],
    });
    getWarnings.mockResolvedValue(response([served]));
    render(withFavourites(
      <WarningsProvider>
        <FurtherAhead
          id="p"
          headingId="further-ahead-h"
          status="ready"
          events={FEED}
          todayStr={TODAY}
          onRetry={vi.fn()}
          onGoToPlan={vi.fn()}
          onShowOnMap={vi.fn()}
          locations={[{ id: 7, name: 'Tynemouth' }, { id: 8, name: 'Bamburgh' }]}
        />
      </WarningsProvider>,
      { places: [8] },
    ));
    await act(async () => {});
    openRows();
    expect(within(card()).getByTestId('window-warning-includes')).toHaveTextContent('Includes your place Bamburgh.');
  });
});


describe('Coming up warning: the places on the map (weather-warnings-plan.md section 16.6, WW3)', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    getWarnings.mockReset();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-08-14T13:00:00Z'));
  });
  afterEach(() => { vi.useRealTimers(); });

  const WITH_REGIONS = {
    ...POLLED,
    locationIds: [1, 2, 3],
    regions: [{ id: 5, name: 'Northumberland', placeCount: 2 }, { id: 6, name: 'Lake District', placeCount: 1 }],
  };
  const card = () => screen.getAllByTestId('coming-up-entry')
    .find((entry) => entry.querySelector('[data-testid="warning-attribution"]'));

  it('offers "These N places on the map ›" and ›-marked region rows, through the map door', async () => {
    const onShowOnMap = vi.fn();
    await mount(response([WITH_REGIONS]), FEED, { onShowOnMap });
    const door = within(card()).getByTestId('window-warning-places-door');
    expect(door).toHaveTextContent('These 3 places on the map ›');
    const rows = within(card()).getAllByTestId('window-warning-region-door');
    expect(rows).toHaveLength(2);
    // They go to another view, so each carries the ›.
    rows.forEach((row) => expect(row.textContent).toContain('›'));

    fireEvent.click(door);
    expect(onShowOnMap).toHaveBeenCalledWith({
      kind: 'warning',
      date: '2026-08-15',
      eventType: 'SUNSET',
      warningId: 'w-yellow-wind',
      regionId: null,
    });
  });

  it('a region row opens the map on that region only', async () => {
    const onShowOnMap = vi.fn();
    await mount(response([WITH_REGIONS]), FEED, { onShowOnMap });
    fireEvent.click(within(card()).getAllByTestId('window-warning-region-door')[1]);
    expect(onShowOnMap).toHaveBeenCalledWith(expect.objectContaining({ kind: 'warning', regionId: 6 }));
  });

  it('is absent when the warning is wholly beyond the map\'s windows (today to T+3)', async () => {
    const later = {
      ...WITH_REGIONS, validFrom: '2026-08-25T06:00:00Z', validTo: '2026-08-26T18:00:00Z',
    };
    await mount(response([later]));
    expect(within(card()).queryByTestId('window-warning-places-door')).toBeNull();
    expect(within(card()).queryAllByTestId('window-warning-region-door')).toHaveLength(0);
  });

  it('counts the map\'s horizon from the pane\'s own today, not a second reading of the clock', async () => {
    // The pane says it is the 25th (T+3 is the 28th), so a warning running 15th to 20th is behind it.
    await mount(response([WITH_REGIONS]), FEED, { todayStr: '2026-08-25' });
    expect(within(card()).queryByTestId('window-warning-places-door')).toBeNull();
  });

  it('is absent when the pane knows there is no forecast to map (every map door is withheld)', async () => {
    await mount(response([WITH_REGIONS]), FEED, { forecastDates: [] });
    expect(within(card()).queryByTestId('window-warning-places-door')).toBeNull();
  });

  it('is offered when the pane has no opinion on the forecast dates', async () => {
    await mount(response([WITH_REGIONS]), FEED, { forecastDates: null });
    expect(within(card()).getByTestId('window-warning-places-door')).toBeInTheDocument();
  });

  it('is absent for a warning that covers no place of ours', async () => {
    await mount(response([{ ...WITH_REGIONS, locationIds: [] }]));
    expect(within(card()).queryByTestId('window-warning-places-door')).toBeNull();
  });
});
