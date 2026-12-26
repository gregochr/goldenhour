/**
 * `MapView` → `MapCallout` wiring for overlay convergence C2
 * (`docs/engineering/overlay-convergence-plan.md` §3 C2): the travel-day flag the callout's notice
 * reads. The callout's own drawing is `MapCalloutFacts.test.jsx`; this file pins that the pane hands
 * it the flag, and that the flag follows the operator's travel ranges rather than being true or
 * false by default.
 *
 * What breaks if it fails: the callout never says why a travel day has no rating (the popup's
 * notice died with the overlay), or says it on every day.
 *
 * `MapLabels` is a probe button and `MapCallout` a prop probe — their own behaviour is their own
 * test files' job.
 */
import './mapViewQuietMocks.jsx';
import {
  renderSpotMap,
} from './mapViewSpotMocks.jsx';
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';

vi.mock('../components/map/MapLabels.jsx', () => ({
  default: (props) => (
    <button type="button" data-testid="probe-chip" onClick={() => props.onSelect('Bamburgh-0')}>chip</button>
  ),
}));
vi.mock('../components/map/MapCallout.jsx', () => ({
  default: (props) => (
    <div
      data-testid="callout-probe"
      data-travel={String(props.travelDay)}
      data-level={props.auroraAlertLevel ?? ''}
    />
  ),
}));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));

import MapView from '../components/MapView.jsx';
import { fetchTravelDayRanges } from '../api/travelDayApi.js';

const renderMap = (props) => renderSpotMap(MapView, props);

/** The lazy `MapLabels` resolves behind `Suspense`; wait for its probe, press it, read the callout. */
async function selectBamburgh() {
  await act(async () => {
    await new Promise((resolve) => { setTimeout(resolve, 0); });
  });
  fireEvent.click(screen.getByTestId('probe-chip'));
  return screen.findByTestId('callout-probe');
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe('MapView — the callout\'s travel-day flag (overlay convergence C2)', () => {
  it('is true when the window\'s date falls inside a travel range', async () => {
    fetchTravelDayRanges.mockResolvedValue([{ startDate: '2026-01-14', endDate: '2026-01-16' }]);
    await renderMap();
    expect((await selectBamburgh()).dataset.travel).toBe('true');
  });

  it('is false outside every range', async () => {
    fetchTravelDayRanges.mockResolvedValue([{ startDate: '2026-02-01', endDate: '2026-02-03' }]);
    await renderMap();
    expect((await selectBamburgh()).dataset.travel).toBe('false');
  });

  it('is false with no ranges at all', async () => {
    fetchTravelDayRanges.mockResolvedValue([]);
    await renderMap();
    expect((await selectBamburgh()).dataset.travel).toBe('false');
  });

  it('hands no aurora level on a solar window', async () => {
    fetchTravelDayRanges.mockResolvedValue([]);
    await renderMap();
    expect((await selectBamburgh()).dataset.level).toBe('');
  });
});
