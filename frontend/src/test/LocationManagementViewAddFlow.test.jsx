import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import LocationManagementView from '../components/LocationManagementView.jsx';

vi.mock('../api/locationNotesApi', async () => (await import('./locationManagementMocks.js')).locationNotesApiMock());
vi.mock('../api/forecastApi', async () => (await import('./locationManagementMocks.js')).forecastApiMock());
vi.mock('../api/regionApi', async () => (await import('./locationManagementMocks.js')).regionApiMock());
vi.mock('../api/areaApi', async () => (await import('./locationManagementMocks.js')).areaApiMock());
vi.mock('../api/tideApi', async () => (await import('./locationManagementMocks.js')).tideApiMock());
vi.mock('../api/driveTimesAdminApi', async () => (await import('./locationManagementMocks.js')).driveTimesAdminApiMock());
vi.mock('../api/seasons', async () => (await import('./locationManagementMocks.js')).seasonsApiMock());

import { fetchLocations, addLocation, geocodePlace, enrichLocation } from '../api/forecastApi';
import { fetchRegions } from '../api/regionApi';
import { fetchAreas, fetchUncoveredLocations, fetchLocationAliases } from '../api/areaApi';
import { fetchTideStats } from '../api/tideApi';
import { ADD_TIMED_OUT_MESSAGE } from '../hooks/useLocationAdd.js';

/*
 * The add flow, driven only by promises the test settles itself: the save (addLocation) and the re-read that follows
 * it (the second fetchLocations) are deferred, so every ordering is exact and nothing here waits on a clock. Each
 * assertion waits on DOM state (findBy / waitFor), never on elapsed time.
 */

/** A promise whose settling the test controls. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const base = {
  lat: 55, lon: -1.5, enabled: true, solarEventType: ['SUNRISE', 'SUNSET'], locationType: ['LANDSCAPE'], tideType: [],
  region: null, subRegionName: null, bortleClass: null, consecutiveFailures: 0, mistProne: false,
};
const ALNMOUTH = { ...base, id: 1, name: 'Alnmouth' };
const BAMBURGH = { ...base, id: 2, name: 'Bamburgh' };
const LATRIGG = { ...base, id: 99, name: 'Latrigg' };

const row = (name) => screen.findByRole('button', { name: new RegExp(`^${name},`) });

/** Opens Add location, looks Latrigg up and presses the form's submit button, once the save is out. */
async function submitLatrigg() {
  fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
  fireEvent.change(screen.getByTestId('place-name-input'), { target: { value: 'Latrigg' } });
  fireEvent.click(screen.getByTestId('geocode-btn'));
  await screen.findByTestId('location-geocode-result');
  fireEvent.click(screen.getByTestId('location-add-submit'));
  await waitFor(() => expect(addLocation).toHaveBeenCalledTimes(1));
}

describe('LocationManagementView — the add flow, with test-controlled promises', () => {
  let save;
  let reread;

  beforeEach(() => {
    vi.clearAllMocks();
    window.location.hash = '';
    save = deferred();
    reread = deferred();
    addLocation.mockReturnValue(save.promise);
    // The first read lists the page; the read after the save is the test's to settle.
    fetchLocations.mockResolvedValueOnce([ALNMOUTH, BAMBURGH]).mockReturnValue(reread.promise);
    fetchRegions.mockResolvedValue([]);
    fetchAreas.mockResolvedValue([]);
    fetchUncoveredLocations.mockResolvedValue([]);
    fetchLocationAliases.mockResolvedValue({});
    fetchTideStats.mockResolvedValue(null);
    geocodePlace.mockResolvedValue({ lat: 54.6, lon: -3.1, displayName: 'Latrigg, UK' });
    enrichLocation.mockResolvedValue({ bortleClass: 3, skyBrightnessSqm: 21.7, elevationMetres: 368, gridLat: 54.6, gridLng: -3.1 });
  });

  // A promise left pending would hold React 19's async actions for the rest of the file: settle whatever is left.
  afterEach(async () => {
    await act(async () => {
      save.resolve(LATRIGG);
      save.reject(new Error('settled by afterEach'));
      reread.resolve([ALNMOUTH, BAMBURGH, LATRIGG]);
    });
  });

  it('opens the new location\'s panel only once the save has resolved and the list has been re-read', async () => {
    render(<LocationManagementView onLocationsChanged={() => {}} />);
    await submitLatrigg();
    await act(async () => { save.resolve(LATRIGG); });
    await waitFor(() => expect(fetchLocations).toHaveBeenCalledTimes(2));
    // The re-read is still out: the form is still the panel.
    expect(screen.getByRole('complementary', { name: 'Add location' })).toBeInTheDocument();
    await act(async () => { reread.resolve([ALNMOUTH, BAMBURGH, LATRIGG]); });
    expect(await screen.findByRole('complementary', { name: 'Location Latrigg' })).toBeInTheDocument();
    expect(screen.queryByTestId('location-add-submit')).toBeNull();
    expect(window.location.hash).toBe('#manage/locations/99');
    expect(await row('Latrigg')).toBeInTheDocument();
  });

  it('leaves the row the admin opened while saving selected when the save resolves later', async () => {
    const onChanged = vi.fn();
    render(<LocationManagementView onLocationsChanged={onChanged} />);
    await submitLatrigg();
    fireEvent.click(await row('Bamburgh'));
    expect(await screen.findByRole('complementary', { name: 'Location Bamburgh' })).toBeInTheDocument();
    await act(async () => { save.resolve(LATRIGG); });
    await act(async () => { reread.resolve([ALNMOUTH, BAMBURGH, LATRIGG]); });
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('complementary', { name: 'Location Bamburgh' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#manage/locations/2');
    expect(await row('Latrigg')).toBeInTheDocument();
  });

  it('keeps the form gone when the admin closed it while saving and the save resolves later', async () => {
    const onChanged = vi.fn();
    render(<LocationManagementView onLocationsChanged={onChanged} />);
    await submitLatrigg();
    fireEvent.click(screen.getByRole('button', { name: /^Close / }));
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    await act(async () => { save.resolve(LATRIGG); });
    await act(async () => { reread.resolve([ALNMOUTH, BAMBURGH, LATRIGG]); });
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(await row('Latrigg')).toBeInTheDocument();
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.queryByTestId('location-add-submit')).toBeNull();
    expect(window.location.hash).toBe('#manage/locations');
  });

  it('clears saving, shows the refusal and keeps the form and its text when the save is refused', async () => {
    const onChanged = vi.fn();
    render(<LocationManagementView onLocationsChanged={onChanged} />);
    await submitLatrigg();
    expect(screen.getByTestId('location-add-submit')).toHaveTextContent('Adding…');
    await act(async () => {
      save.reject({ response: { status: 400, data: { error: "A location named 'Latrigg' already exists" } } });
    });
    expect(await screen.findByTestId('location-add-error')).toHaveTextContent("A location named 'Latrigg' already exists");
    await waitFor(() => expect(screen.getByTestId('location-add-submit')).toHaveTextContent('Add location'));
    expect(screen.getByTestId('location-add-submit')).toBeEnabled();
    expect(screen.getByRole('complementary', { name: 'Add location' })).toBeInTheDocument();
    expect(screen.getByTestId('place-name-input')).toHaveValue('Latrigg');
    expect(screen.getByTestId('location-geocode-result')).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
    expect(fetchLocations).toHaveBeenCalledTimes(1);
  });

  it('on a timeout clears saving, re-reads the list, says the save may have gone through and keeps the form', async () => {
    const onChanged = vi.fn();
    render(<LocationManagementView onLocationsChanged={onChanged} />);
    await submitLatrigg();
    await act(async () => { save.reject(Object.assign(new Error('timeout of 90000ms exceeded'), { code: 'ECONNABORTED' })); });
    await waitFor(() => expect(fetchLocations).toHaveBeenCalledTimes(2));
    await act(async () => { reread.resolve([ALNMOUTH, BAMBURGH, LATRIGG]); });
    expect(await screen.findByTestId('location-add-error')).toHaveTextContent(ADD_TIMED_OUT_MESSAGE);
    await waitFor(() => expect(screen.getByTestId('location-add-submit')).toHaveTextContent('Add location'));
    expect(screen.getByRole('complementary', { name: 'Add location' })).toBeInTheDocument();
    expect(screen.getByTestId('place-name-input')).toHaveValue('Latrigg');
    // The saved row is in the list for the admin to see, and nothing was selected for them.
    expect(await row('Latrigg')).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });
});
