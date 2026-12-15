import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import LocationManagementView from '../components/LocationManagementView.jsx';

vi.mock('../api/forecastApi', () => ({
  fetchLocations: vi.fn(),
  addLocation: vi.fn(),
  updateLocation: vi.fn(),
  setLocationEnabled: vi.fn(),
  geocodePlace: vi.fn(),
  enrichLocation: vi.fn(),
  resetLocationFailures: vi.fn(),
  fetchValleyFloorCandidates: vi.fn(),
  fetchValleyFloorCell: vi.fn(),
}));
vi.mock('../api/regionApi', () => ({ fetchRegions: vi.fn() }));
vi.mock('../api/areaApi', () => ({
  fetchAreas: vi.fn(),
  fetchUncoveredLocations: vi.fn(),
  createArea: vi.fn(),
  updateArea: vi.fn(),
  setAreaLocations: vi.fn(),
  deleteArea: vi.fn(),
  fetchLocationAliases: vi.fn(),
  setLocationAliases: vi.fn(),
}));
vi.mock('../api/tideApi', () => ({ fetchTideStats: vi.fn(), fetchAllTideStats: vi.fn() }));
vi.mock('../api/driveTimesAdminApi', () => ({ fetchUnroutableLocations: vi.fn(() => Promise.resolve([])) }));

import {
  fetchLocations, addLocation, geocodePlace, enrichLocation,
} from '../api/forecastApi';
import { fetchRegions } from '../api/regionApi';
import { fetchAreas, fetchUncoveredLocations, fetchLocationAliases } from '../api/areaApi';
import { fetchTideStats } from '../api/tideApi';

const base = {
  lat: 55, lon: -1.5, enabled: true, solarEventType: ['SUNRISE', 'SUNSET'], locationType: ['LANDSCAPE'], tideType: [],
  region: null, subRegionName: null, bortleClass: null, consecutiveFailures: 0, mistProne: false,
};
const ALNMOUTH = { ...base, id: 1, name: 'Alnmouth' };
const LATRIGG = { ...base, id: 99, name: 'Latrigg' };

// The list pane's own button, scoped to the pane: while a form is open its submit button can share the name.
const listAddButton = () => within(screen.getByTestId('locations-list-pane')).getByRole('button', { name: 'Add location' });

// Open Add location, look up Latrigg and press the form's own submit button.
async function fillAndSubmit() {
  await screen.findByTestId('locations-list-pane');
  fireEvent.click(listAddButton());
  fireEvent.change(screen.getByTestId('place-name-input'), { target: { value: 'Latrigg' } });
  fireEvent.click(screen.getByTestId('geocode-btn'));
  await screen.findByTestId('location-geocode-result');
  fireEvent.click(screen.getByTestId('location-add-submit'));
  await waitFor(() => expect(addLocation).toHaveBeenCalledTimes(1));
}

describe('LocationManagementView — Add location pressed while an add is saving', () => {
  let finish;
  let fail;

  beforeEach(() => {
    vi.clearAllMocks();
    window.location.hash = '';
    finish = undefined;
    fail = undefined;
    fetchLocations.mockResolvedValue([ALNMOUTH]);
    fetchRegions.mockResolvedValue([]);
    fetchAreas.mockResolvedValue([]);
    fetchUncoveredLocations.mockResolvedValue([]);
    fetchLocationAliases.mockResolvedValue({});
    fetchTideStats.mockResolvedValue(null);
    geocodePlace.mockResolvedValue({ lat: 54.6, lon: -3.1, displayName: 'Latrigg, UK' });
    enrichLocation.mockResolvedValue({ bortleClass: 3, skyBrightnessSqm: 21.7, elevationMetres: 368, gridLat: 54.6, gridLng: -3.1 });
  });

  // A promise left pending would hold React 19's async actions for the rest of the file, so settle whichever the test
  // did not.
  afterEach(async () => {
    await act(async () => {
      finish?.(LATRIGG);
      fail?.(new Error('settled by afterEach'));
    });
    vi.restoreAllMocks();
  });

  it('ignores the press, keeps the admin\'s form, and selects the new location when the save finishes', async () => {
    addLocation.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    fetchLocations.mockResolvedValueOnce([ALNMOUTH]).mockResolvedValue([ALNMOUTH, LATRIGG]);
    render(<LocationManagementView onLocationsChanged={() => {}} />);
    await fillAndSubmit();
    fireEvent.click(listAddButton());
    expect(screen.getByRole('complementary', { name: 'Add location' })).toBeInTheDocument();
    expect(screen.getByTestId('place-name-input')).toHaveValue('Latrigg');
    expect(screen.getByTestId('location-geocode-result')).toBeInTheDocument();
    expect(screen.getByTestId('location-add-submit')).toHaveTextContent('Adding…');
    await act(async () => { finish(LATRIGG); });
    expect(await screen.findByRole('complementary', { name: 'Location Latrigg' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#manage/locations/99');
    expect(addLocation).toHaveBeenCalledTimes(1);
  });

  it('still starts a fresh blank form when pressed after the save has completed', async () => {
    addLocation.mockResolvedValue({});
    render(<LocationManagementView onLocationsChanged={() => {}} />);
    await fillAndSubmit();
    await waitFor(() => expect(screen.queryByTestId('location-add-submit')).toBeNull());
    fireEvent.click(listAddButton());
    expect(screen.getByRole('complementary', { name: 'Add location' })).toBeInTheDocument();
    expect(screen.getByTestId('place-name-input')).toHaveValue('');
    expect(screen.queryByTestId('location-geocode-result')).toBeNull();
    expect(addLocation).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe('#manage/locations');
  });

  it('still starts a fresh blank form when pressed after the save failed', async () => {
    addLocation.mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    render(<LocationManagementView onLocationsChanged={() => {}} />);
    await fillAndSubmit();
    await act(async () => { fail(new Error('boom')); });
    await waitFor(() => expect(screen.getByTestId('location-add-submit')).toHaveTextContent('Add location'));
    fireEvent.click(listAddButton());
    expect(screen.getByRole('complementary', { name: 'Add location' })).toBeInTheDocument();
    expect(screen.getByTestId('place-name-input')).toHaveValue('');
    expect(screen.queryByTestId('location-geocode-result')).toBeNull();
  });
});
