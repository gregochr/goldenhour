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
  fetchLocations, addLocation, updateLocation, geocodePlace, enrichLocation, setLocationEnabled,
} from '../api/forecastApi';
import { fetchRegions } from '../api/regionApi';
import { fetchAreas, fetchUncoveredLocations, fetchLocationAliases } from '../api/areaApi';
import { fetchTideStats } from '../api/tideApi';

const base = {
  lat: 55, lon: -1.5, enabled: true, solarEventType: ['SUNRISE', 'SUNSET'], locationType: ['LANDSCAPE'], tideType: [],
  region: null, subRegionName: null, bortleClass: null, consecutiveFailures: 0, mistProne: false,
};
const ALNMOUTH = { ...base, id: 1, name: 'Alnmouth' };
const BAMBURGH = { ...base, id: 2, name: 'Bamburgh' };

const row = (name) => screen.findByRole('button', { name: new RegExp(`^${name},`) });

function renderView(props = {}) {
  return render(<LocationManagementView onLocationsChanged={() => {}} {...props} />);
}

function hashChanged(hash) {
  window.location.hash = hash;
  fireEvent(window, new HashChangeEvent('hashchange'));
}

describe('LocationManagementView — its named steps', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.location.hash = '';
    fetchLocations.mockResolvedValue([ALNMOUTH, BAMBURGH]);
    fetchRegions.mockResolvedValue([]);
    fetchAreas.mockResolvedValue([]);
    fetchUncoveredLocations.mockResolvedValue([]);
    fetchLocationAliases.mockResolvedValue({});
    fetchTideStats.mockResolvedValue(null);
    updateLocation.mockResolvedValue({});
    geocodePlace.mockResolvedValue({ lat: 54.6, lon: -3.1, displayName: 'Latrigg, UK' });
    enrichLocation.mockResolvedValue({ bortleClass: 3, skyBrightnessSqm: 21.7, elevationMetres: 368, gridLat: 54.6, gridLng: -3.1 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the loading line while the locations are read and removes it once they are listed', async () => {
    renderView();
    expect(screen.getByText('Loading locations...')).toBeInTheDocument();
    await row('Alnmouth');
    expect(screen.queryByText('Loading locations...')).toBeNull();
  });

  it('draws no panel while nothing is selected and nothing is being added', async () => {
    renderView();
    await row('Alnmouth');
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('names the panel Add location while adding and Location Alnmouth once a row is chosen', async () => {
    renderView();
    fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
    expect(screen.getByRole('complementary', { name: 'Add location' })).toBeInTheDocument();
    fireEvent.click(await row('Alnmouth'));
    expect(screen.getByRole('complementary', { name: 'Location Alnmouth' })).toBeInTheDocument();
    expect(screen.queryByTestId('location-add-submit')).toBeNull();
  });

  it('leaves an open edit draft behind when another location is selected, and does not bring it back', async () => {
    renderView();
    fireEvent.click(await row('Alnmouth'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByTestId('location-edit-name'), { target: { value: 'Draft' } });
    fireEvent.click(await row('Bamburgh'));
    fireEvent.click(await row('Alnmouth'));
    expect(screen.queryByTestId('location-edit-name')).toBeNull();
    expect(screen.getByRole('complementary', { name: 'Location Alnmouth' })).toBeInTheDocument();
  });

  it('closing the panel from the edit form and reopening the row shows the location panel, not the edit form', async () => {
    renderView();
    fireEvent.click(await row('Alnmouth'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: /^Close / }));
    expect(screen.queryByRole('complementary')).toBeNull();
    fireEvent.click(await row('Alnmouth'));
    expect(screen.queryByTestId('location-edit-name')).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  });

  it('Add location while editing clears the address, and reopening the row after cancelling shows the location panel', async () => {
    renderView();
    fireEvent.click(await row('Alnmouth'));
    expect(window.location.hash).toBe('#manage/locations/1');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add location' }));
    expect(window.location.hash).toBe('#manage/locations');
    fireEvent.click(screen.getByTestId('location-add-cancel'));
    fireEvent.click(await row('Alnmouth'));
    expect(screen.queryByTestId('location-edit-name')).toBeNull();
  });

  it('leaves Add location when the address names a location', async () => {
    renderView();
    fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
    expect(screen.getByRole('complementary', { name: 'Add location' })).toBeInTheDocument();
    hashChanged('#manage/locations/2');
    expect(await screen.findByRole('complementary', { name: 'Location Bamburgh' })).toBeInTheDocument();
  });

  it('keeps Add location open when a selected location is cleared from the address while adding', async () => {
    renderView();
    fireEvent.click(await row('Alnmouth'));
    fireEvent.click(screen.getByRole('button', { name: 'Add location' }));
    expect(screen.getByRole('complementary', { name: 'Add location' })).toBeInTheDocument();
    hashChanged('#manage/locations');
    expect(screen.getByRole('complementary', { name: 'Add location' })).toBeInTheDocument();
  });

  it('replaces, never pushes, when the address names a location the list does not hold', async () => {
    window.location.hash = '#manage/locations/999';
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');
    renderView();
    await row('Alnmouth');
    await waitFor(() => expect(window.location.hash).toBe('#manage/locations'));
    expect(push).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledWith(undefined, '', '#manage/locations');
  });

  it('does not close the panel on Escape while a save is in flight', async () => {
    let finish;
    updateLocation.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    renderView();
    fireEvent.click(await row('Alnmouth'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByTestId('location-edit-save'));
    await waitFor(() => expect(screen.getByTestId('location-edit-save')).toHaveTextContent('Saving…'));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.getByTestId('location-edit-save')).toBeInTheDocument();
    finish({});
    await waitFor(() => expect(screen.queryByTestId('location-edit-save')).toBeNull());
  });

  it('Escape steps back from the edit form to the panel, then closes the panel', async () => {
    renderView();
    fireEvent.click(await row('Alnmouth'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('location-edit-name')).toBeNull();
    expect(screen.getByRole('complementary', { name: 'Location Alnmouth' })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('closes the panel when the search filters the selected location out of the list', async () => {
    renderView();
    fireEvent.click(await row('Alnmouth'));
    fireEvent.change(screen.getByPlaceholderText('Search name or sub-region'), { target: { value: 'Bamb' } });
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
  });

  it('keeps the panel open while the search still lists the selected location', async () => {
    renderView();
    fireEvent.click(await row('Alnmouth'));
    fireEvent.change(screen.getByPlaceholderText('Search name or sub-region'), { target: { value: 'Alnm' } });
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Bamburgh,/ })).toBeNull());
    expect(screen.getByRole('complementary', { name: 'Location Alnmouth' })).toBeInTheDocument();
  });

  it('after a successful add, closes the form, tells the app and selects the new location', async () => {
    const created = { ...base, id: 99, name: 'Latrigg' };
    addLocation.mockResolvedValue(created);
    fetchLocations.mockResolvedValueOnce([ALNMOUTH, BAMBURGH]).mockResolvedValue([ALNMOUTH, BAMBURGH, created]);
    const onChanged = vi.fn();
    renderView({ onLocationsChanged: onChanged });
    fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
    fireEvent.change(screen.getByTestId('place-name-input'), { target: { value: 'Latrigg' } });
    fireEvent.click(screen.getByTestId('geocode-btn'));
    await screen.findByTestId('location-geocode-result');
    fireEvent.click(screen.getByTestId('location-add-submit'));
    expect(await screen.findByRole('complementary', { name: 'Location Latrigg' })).toBeInTheDocument();
    expect(screen.queryByTestId('location-add-submit')).toBeNull();
    expect(window.location.hash).toBe('#manage/locations/99');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('closes the Add location form after an add whose reply has no id, selecting nothing', async () => {
    addLocation.mockResolvedValue({});
    const onChanged = vi.fn();
    renderView({ onLocationsChanged: onChanged });
    fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
    fireEvent.change(screen.getByTestId('place-name-input'), { target: { value: 'Latrigg' } });
    fireEvent.click(screen.getByTestId('geocode-btn'));
    await screen.findByTestId('location-geocode-result');
    fireEvent.click(screen.getByTestId('location-add-submit'));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId('location-add-submit')).toBeNull());
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(window.location.hash).toBe('#manage/locations');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('does not close the Add location form on Escape while the add is saving', async () => {
    let finish;
    addLocation.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    renderView();
    fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
    fireEvent.change(screen.getByTestId('place-name-input'), { target: { value: 'Latrigg' } });
    fireEvent.click(screen.getByTestId('geocode-btn'));
    await screen.findByTestId('location-geocode-result');
    fireEvent.click(screen.getByTestId('location-add-submit'));
    await waitFor(() => expect(addLocation).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.getByRole('complementary', { name: 'Add location' })).toBeInTheDocument();
    finish({ ...base, id: 99, name: 'Latrigg' });
    expect(await screen.findByRole('complementary', { name: 'Location Latrigg' })).toBeInTheDocument();
  });

  it('adds the created location to the list when the re-read lacks it', async () => {
    addLocation.mockResolvedValue({ ...base, id: 99, name: 'Latrigg' });
    renderView();
    fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
    fireEvent.change(screen.getByTestId('place-name-input'), { target: { value: 'Latrigg' } });
    fireEvent.click(screen.getByTestId('geocode-btn'));
    await screen.findByTestId('location-geocode-result');
    fireEvent.click(screen.getByTestId('location-add-submit'));
    expect(await screen.findByRole('complementary', { name: 'Location Latrigg' })).toBeInTheDocument();
    expect(await row('Latrigg')).toBeInTheDocument();
  });

  it('keeps the opened row selected when an add finishes after another row was opened while it was saving', async () => {
    let finish;
    addLocation.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    fetchLocations.mockResolvedValueOnce([ALNMOUTH, BAMBURGH]).mockResolvedValue([ALNMOUTH, BAMBURGH, { ...base, id: 99, name: 'Latrigg' }]);
    const onChanged = vi.fn();
    renderView({ onLocationsChanged: onChanged });
    fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
    fireEvent.change(screen.getByTestId('place-name-input'), { target: { value: 'Latrigg' } });
    fireEvent.click(screen.getByTestId('geocode-btn'));
    await screen.findByTestId('location-geocode-result');
    fireEvent.click(screen.getByTestId('location-add-submit'));
    fireEvent.click(await row('Bamburgh'));
    finish({ ...base, id: 99, name: 'Latrigg' });
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('complementary', { name: 'Location Bamburgh' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#manage/locations/2');
    expect(await row('Latrigg')).toBeInTheDocument();
  });

  it('reports the attention count once loaded', async () => {
    const failing = { ...BAMBURGH, consecutiveFailures: 2, lastFailureAt: '2026-10-02T03:00:00' };
    fetchLocations.mockResolvedValue([ALNMOUTH, failing]);
    const onCount = vi.fn();
    renderView({ onAttentionCountChange: onCount });
    await row('Alnmouth');
    await waitFor(() => expect(onCount).toHaveBeenCalledWith(1));
    expect(onCount).not.toHaveBeenCalledWith(0);
  });

  it('keeps the attention count from the stored list while Turn back on is still in flight', async () => {
    const off = { ...BAMBURGH, enabled: false, disabledReason: 'Auto-disabled after 3 consecutive failed scheduled runs.' };
    fetchLocations.mockResolvedValue([ALNMOUTH, off]);
    setLocationEnabled.mockReturnValue(new Promise(() => {}));
    const onCount = vi.fn();
    renderView({ onAttentionCountChange: onCount });
    fireEvent.click(await row('Bamburgh'));
    await waitFor(() => expect(onCount).toHaveBeenCalledWith(1));
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(setLocationEnabled).toHaveBeenCalledWith(2, true));
    expect(onCount).not.toHaveBeenCalledWith(0);
  });

  it('reports no attention count while the locations could not be loaded', async () => {
    fetchLocations.mockRejectedValue(new Error('down'));
    const onCount = vi.fn();
    renderView({ onAttentionCountChange: onCount });
    expect(await screen.findByText("Couldn't load locations.")).toBeInTheDocument();
    expect(onCount).not.toHaveBeenCalled();
  });

  describe('Add location while an add is saving', () => {
    const LATRIGG = { ...base, id: 99, name: 'Latrigg' };
    let finish;
    let fail;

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

    beforeEach(() => {
      finish = undefined;
      fail = undefined;
    });

    // A promise left pending would hold React 19's async actions for the rest of the file, so settle whichever the
    // test did not.
    afterEach(async () => {
      await act(async () => {
        finish?.(LATRIGG);
        fail?.(new Error('settled by afterEach'));
      });
    });

    it('ignores the press, keeps the admin\'s form, and selects the new location when the save finishes', async () => {
      addLocation.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
      fetchLocations.mockResolvedValueOnce([ALNMOUTH]).mockResolvedValue([ALNMOUTH, LATRIGG]);
      renderView();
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
      renderView();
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
      renderView();
      await fillAndSubmit();
      await act(async () => { fail(new Error('boom')); });
      await waitFor(() => expect(screen.getByTestId('location-add-submit')).toHaveTextContent('Add location'));
      fireEvent.click(listAddButton());
      expect(screen.getByRole('complementary', { name: 'Add location' })).toBeInTheDocument();
      expect(screen.getByTestId('place-name-input')).toHaveValue('');
      expect(screen.queryByTestId('location-geocode-result')).toBeNull();
    });
  });
});
