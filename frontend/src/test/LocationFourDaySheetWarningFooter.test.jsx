import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import LocationFourDaySheet from '../components/LocationFourDaySheet.jsx';
import { NO_WARNINGS } from '../context/WarningsContext.jsx';
import { buildSlotIndex } from '../utils/locationSheet.js';
import { ATTRIBUTION, METOFFICE_URL, warning } from './warningsFixture.js';

const served = { value: NO_WARNINGS };

vi.mock('../context/WarningsContext.jsx', async (importOriginal) => ({
  ...(await importOriginal()),
  useWarnings: () => served.value,
}));

/**
 * The attribution footer under the four-day sheet's rows (weather-warnings-plan.md W2): owed whenever a chip is shown,
 * and nowhere else.
 *
 * <p><b>What breaks if these fail:</b> the licence's attribution line goes missing under a sheet that shows a warning
 * on only some of its rows, or is printed under a sheet that shows none.
 */

const SPOT = { id: 7, name: 'Bamburgh', regionName: 'Northumberland' };
const WINDOWS = [
  { key: '2026-08-14:SUNSET', date: '2026-08-14', targetType: 'SUNSET', dow: 'Fri', sunrise: false, label: 'Tonight Sunset', time: '20:37', verdictLabel: 'Worth it', confidence: 'high', away: false },
  { key: '2026-08-15:SUNRISE', date: '2026-08-15', targetType: 'SUNRISE', dow: 'Sat', sunrise: true, label: 'Tomorrow Sunrise', time: '05:38', verdictLabel: 'Maybe', confidence: 'high', away: false },
];
const slot = (date, targetType, eventTime) => ({
  date,
  eventSummaries: [{
    targetType,
    regions: [{ regionName: 'Northumberland', confidence: 'medium', slots: [{ locationId: 7, locationName: 'Bamburgh', solarEventTime: eventTime }] }],
  }],
});
const SLOTS = buildSlotIndex([
  slot('2026-08-14', 'SUNSET', '2026-08-14T19:41:00'),
  slot('2026-08-15', 'SUNRISE', '2026-08-15T04:38:00'),
]);

const feed = (warnings, over = {}) => ({
  ...NO_WARNINGS, enabled: true, warnings, metOfficeUrl: METOFFICE_URL, attribution: ATTRIBUTION, answered: true, ...over,
});

const draw = () => render(
  <LocationFourDaySheet spot={SPOT} windows={WINDOWS} slotIndex={SLOTS} todayStr="2026-08-14" onClose={() => {}} />,
);

// Valid across Friday's sunset instant only: Saturday's sunrise (04:38 the next morning) falls outside it.
const FRIDAY_ONLY = warning({ validFrom: '2026-08-14T12:00:00Z', validTo: '2026-08-14T23:00:00Z', locationIds: [7] });

describe('LocationFourDaySheet — the warnings attribution footer', () => {
  beforeEach(() => { served.value = NO_WARNINGS; });

  it('prints the attribution once when only some of the rows carry a warning', () => {
    served.value = feed([FRIDAY_ONLY]);
    draw();
    const rows = screen.getAllByTestId('location-sheet-row');
    expect(within(rows[0]).getAllByTestId('warning-chip')).toHaveLength(1);
    expect(within(rows[1]).queryAllByTestId('warning-chip')).toHaveLength(0);
    expect(screen.getAllByTestId('warning-footer')).toHaveLength(1);
    expect(screen.getByTestId('warning-source-link')).toHaveAttribute('href', METOFFICE_URL);
  });

  it('prints no footer while the feed is on and fresh and no row carries a warning', () => {
    served.value = feed([]);
    draw();
    expect(screen.queryByTestId('warning-footer')).toBeNull();
    expect(screen.queryAllByTestId('warning-chip')).toHaveLength(0);
  });

  it('prints the stale line when the feed is stale, even with no warning on any row', () => {
    served.value = feed([], { stale: true, lastCheckedAt: '2026-08-14T13:05:00Z' });
    draw();
    expect(screen.getByTestId('warning-stale')).toBeInTheDocument();
  });

  it('prints nothing about warnings while the feed is off', () => {
    draw();
    expect(screen.queryByTestId('warning-footer')).toBeNull();
    expect(screen.queryAllByTestId('warning-chip')).toHaveLength(0);
  });
});
