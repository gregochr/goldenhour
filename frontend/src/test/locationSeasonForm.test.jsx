/** The season ticks and "Known for" on the add and edit location forms (place-highlights-plan.md S3). Invented. */
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  fireEvent, render, screen, waitFor,
} from '@testing-library/react';
import LocationManagementView from '../components/LocationManagementView.jsx';
import * as areaApi from '../api/areaApi';
import * as forecastApi from '../api/forecastApi';
import { fetchRegions } from '../api/regionApi';
import { fetchTideStats } from '../api/tideApi';
import { fetchAdminSeasons } from '../api/seasons';
import { answerWith, byId, press, type } from './formPinKit.js';
import { FULL_PLACE, openEdit } from './locationHookKit.js';

vi.mock('../api/locationNotesApi', async () => (await import('./locationManagementMocks.js')).locationNotesApiMock());
vi.mock('../api/areaApi', async () => (await import('./locationManagementMocks.js')).areaApiMock());
vi.mock('../api/driveTimesAdminApi', async () => (await import('./locationManagementMocks.js')).driveTimesAdminApiMock());
vi.mock('../api/forecastApi', async () => (await import('./locationManagementMocks.js')).forecastApiMock());
vi.mock('../api/regionApi', async () => (await import('./locationManagementMocks.js')).regionApiMock());
vi.mock('../api/tideApi', async () => (await import('./locationManagementMocks.js')).tideApiMock());
vi.mock('../api/seasons', async () => (await import('./locationManagementMocks.js')).seasonsApiMock());

const SEASONS = [
  { code: 'MOSSFORTNIGHT', label: 'Moss fortnight', enabled: true },
  { code: 'BELLDAYS', label: 'Bell days', enabled: false },
];
const STORED = {
  ...FULL_PLACE, seasons: [{ code: 'MOSSFORTNIGHT', note: 'North gate' }], knownFor: 'Still water',
};

beforeEach(() => {
  vi.clearAllMocks();
  window.location.hash = '';
  Element.prototype.scrollIntoView = vi.fn();
  answerWith({ ...areaApi, ...forecastApi, fetchRegions, fetchTideStats, fetchAdminSeasons }, {
    fetchTideStats: null,
    fetchRegions: [{ id: 2, name: 'Lakes', enabled: true }],
    fetchLocations: [STORED],
    addLocation: { id: 99, name: 'Spot' },
    updateLocation: {},
    fetchAreas: [],
    fetchUncoveredLocations: [],
    fetchLocationAliases: {},
    fetchAdminSeasons: SEASONS,
  });
});
afterEach(() => { delete Element.prototype.scrollIntoView; });

async function edit() {
  render(<LocationManagementView onLocationsChanged={() => {}} />);
  await openEdit(9);
  await screen.findByTestId('location-edit-season-MOSSFORTNIGHT');
}
const saved = async () => {
  press('location-edit-save');
  await waitFor(() => expect(forecastApi.updateLocation).toHaveBeenCalledTimes(1));
  return forecastApi.updateLocation.mock.calls[0][1];
};

describe('the edit form', () => {
  it('shows the stored ticks and words, and marks a switched-off season', async () => {
    await edit();

    expect(byId('location-edit-season-MOSSFORTNIGHT')).toBeChecked();
    expect(byId('location-edit-note-MOSSFORTNIGHT')).toHaveValue('North gate');
    expect(byId('location-edit-known-for')).toHaveValue('Still water');
    expect(screen.getByRole('checkbox', { name: 'Bell days (switched off)' })).not.toBeChecked();
  });

  it('sends neither field when neither is touched', async () => {
    await edit();
    type('location-edit-name', 'Latrigg top');

    const body = await saved();

    expect(body).not.toHaveProperty('seasons');
    expect(body).not.toHaveProperty('knownFor');
  });

  it('sends the whole tick list with its notes, and cleared words as blank', async () => {
    await edit();
    fireEvent.click(byId('location-edit-season-BELLDAYS'));
    type('location-edit-note-BELLDAYS', 'Top lane');
    type('location-edit-known-for', '');

    const body = await saved();

    expect(body.seasons).toEqual([{ code: 'BELLDAYS', note: 'Top lane' }, { code: 'MOSSFORTNIGHT', note: 'North gate' }]);
    expect(body.knownFor).toBe('');
  });
});

describe('the add form', () => {
  it('sends the ticks and words filled in', async () => {
    render(<LocationManagementView onLocationsChanged={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
    press('manual-entry-btn');
    type('manual-name-input', 'Spot');
    type('manual-lat-input', '55');
    type('manual-lon-input', '-1');
    fireEvent.click(await screen.findByTestId('location-add-season-MOSSFORTNIGHT'));
    type('location-add-known-for', ' Mist ');
    press('location-add-submit');

    await waitFor(() => expect(forecastApi.addLocation).toHaveBeenCalledTimes(1));
    expect(forecastApi.addLocation.mock.calls[0][0]).toMatchObject({
      seasons: [{ code: 'MOSSFORTNIGHT', note: null }], knownFor: 'Mist',
    });
  });
});

describe('the ticks', () => {
  it('changes one note without touching another, and unticks', async () => {
    await edit();
    fireEvent.click(byId('location-edit-season-BELLDAYS'));
    type('location-edit-note-BELLDAYS', 'Top lane');
    fireEvent.click(byId('location-edit-season-MOSSFORTNIGHT'));

    const body = await saved();

    expect(body.seasons).toEqual([{ code: 'BELLDAYS', note: 'Top lane' }]);
  });

  it('says when the list cannot be read, without an alert', async () => {
    fetchAdminSeasons.mockRejectedValue(new Error('down'));
    render(<LocationManagementView onLocationsChanged={() => {}} />);
    await openEdit(9);

    expect(await screen.findByTestId('location-edit-seasons-error')).toHaveTextContent('could not be loaded');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
