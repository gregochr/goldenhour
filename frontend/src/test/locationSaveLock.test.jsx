/**
 * While a save or an add is out the form does not change (docs/engineering/reference/platform.md, Locations): the
 * fields are read-only or `aria-disabled`, nothing is `disabled` under the keyboard, and one add is out at a time
 * even across leaving the tab.
 */
import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import LocationManagementView from '../components/LocationManagementView.jsx';
import {
  FULL_PLACE, deferred, expectFormHeld, expectRefusalKeepsFocus, openEdit,
} from './locationHookKit.js';

vi.mock('../api/locationNotesApi', async () => (await import('./locationManagementMocks.js')).locationNotesApiMock());
vi.mock('../api/forecastApi', async () => (await import('./locationManagementMocks.js')).forecastApiMock());
vi.mock('../api/regionApi', async () => (await import('./locationManagementMocks.js')).regionApiMock());
vi.mock('../api/areaApi', async () => (await import('./locationManagementMocks.js')).areaApiMock());
vi.mock('../api/tideApi', async () => (await import('./locationManagementMocks.js')).tideApiMock());
vi.mock('../api/driveTimesAdminApi', async () => (await import('./locationManagementMocks.js')).driveTimesAdminApiMock());
vi.mock('../api/seasons', async () => (await import('./locationManagementMocks.js')).seasonsApiMock());

import { fetchLocations, updateLocation, addLocation, geocodePlace, enrichLocation } from '../api/forecastApi';
import { fetchRegions } from '../api/regionApi';
import { fetchAreas, fetchUncoveredLocations, fetchLocationAliases, setLocationAliases } from '../api/areaApi';
import { fetchTideStats } from '../api/tideApi';

const AREAS = [
  { id: 30, kind: 'SUB_REGION', name: 'Coast', regionId: 2, locationIds: [9] },
  { id: 31, kind: 'SUB_REGION', name: 'Hills', regionId: 2, locationIds: [] },
];
const REGIONS = [{ id: 2, name: 'Lakes', enabled: true }, { id: 3, name: 'Coastline', enabled: true }];
const REFUSAL = { response: { status: 400, data: { error: 'No.' } } };

let save;

beforeEach(() => {
  vi.clearAllMocks();
  window.location.hash = '';
  save = deferred();
  updateLocation.mockReturnValue(save.promise);
  addLocation.mockReturnValue(save.promise);
  fetchLocations.mockResolvedValue([FULL_PLACE]);
  fetchRegions.mockResolvedValue(REGIONS);
  fetchAreas.mockResolvedValue(AREAS);
  fetchUncoveredLocations.mockResolvedValue([]);
  fetchLocationAliases.mockResolvedValue({ 9: ['Fell'] });
  setLocationAliases.mockResolvedValue([]);
  fetchTideStats.mockResolvedValue(null);
  geocodePlace.mockResolvedValue({ lat: 54.6, lon: -3.1, displayName: 'Latrigg, UK' });
  enrichLocation.mockResolvedValue({ bortleClass: 3 });
});

// A save left pending would leave the add marked as out for the next test.
afterEach(async () => {
  await act(async () => {
    save.resolve({ id: 99, name: 'Latrigg' });
    await save.promise.catch(() => {});
  });
});

const view = () => render(<LocationManagementView onLocationsChanged={() => {}} />);
const byId = (id) => screen.getByTestId(id);
const type = (id, value) => fireEvent.change(byId(id), { target: { value } });

/** Opens the edit form, loaded, and presses Save with a new name. */
async function saveEdit() {
  view();
  await openEdit(9);
  await waitFor(() => expect(byId('location-edit-aliases')).toHaveValue('Fell'));
  type('location-edit-name', 'Latrigg Fell');
  fireEvent.click(byId('location-edit-save'));
  await waitFor(() => expect(updateLocation).toHaveBeenCalledTimes(1));
}

/** Opens Add location and looks Latrigg up. */
async function openAdd() {
  fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
  type('place-name-input', 'Latrigg');
  fireEvent.click(byId('geocode-btn'));
  await screen.findByTestId('location-geocode-result');
  await waitFor(() => expect(byId('location-add-submit')).not.toBeDisabled());
}

describe('an edit that is being saved', () => {
  it('holds every control, and nothing pressed or typed changes the form', async () => {
    await saveEdit();

    expectFormHeld(byId('location-edit-panel'));

    expect(updateLocation).toHaveBeenCalledTimes(1);
    expect(byId('location-edit-name')).toHaveAttribute('readonly');
    expect(byId('location-edit-aliases')).toHaveAttribute('readonly');
    expect(byId('location-edit-region')).toHaveAttribute('aria-disabled', 'true');
    expect(byId('location-edit-mist-prone')).toHaveAttribute('aria-disabled', 'true');
  });

  it('never sends as saved a height typed while the save was out', async () => {
    view();
    await openEdit(9);
    await waitFor(() => expect(byId('location-edit-aliases')).toHaveValue('Fell'));
    type('location-edit-elevation', '200');
    type('location-edit-aliases', 'Fell, Top');
    setLocationAliases.mockRejectedValueOnce(REFUSAL);
    fireEvent.click(byId('location-edit-save'));
    type('location-edit-elevation', '300');

    await act(async () => { save.resolve({}); });
    await screen.findByText(/its other names were not/);

    expect(byId('location-edit-elevation')).toHaveValue(200);
    updateLocation.mockResolvedValueOnce({});
    fireEvent.click(byId('location-edit-save'));
    await waitFor(() => expect(updateLocation).toHaveBeenCalledTimes(2));
    expect(updateLocation.mock.calls[1][1]).not.toHaveProperty('elevationMetres');
  });

  it('keeps Save focusable and focused through a refusal, and gives the form back', async () => {
    await saveEdit();

    await expectRefusalKeepsFocus(byId('location-edit-save'), () => save.reject(REFUSAL));

    expect(byId('location-edit-name')).not.toHaveAttribute('readonly');
    expect(screen.getByRole('alert')).toHaveTextContent('No.');
    type('location-edit-name', 'Again');
    expect(byId('location-edit-name')).toHaveValue('Again');
  });
});

describe('an add that is out', () => {
  it('holds every control, and nothing pressed or typed changes the form', async () => {
    view();
    await openAdd();
    fireEvent.click(byId('location-add-submit'));

    expectFormHeld(byId('location-add-panel'));

    expect(addLocation).toHaveBeenCalledTimes(1);
    expect(geocodePlace).toHaveBeenCalledTimes(1);
    expect(byId('place-name-input')).toHaveValue('Latrigg');
    expect(byId('place-name-input')).toHaveAttribute('readonly');
  });

  it('holds the manual coordinates too', async () => {
    view();
    fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
    fireEvent.click(byId('manual-entry-btn'));
    type('manual-name-input', 'Spot');
    type('manual-lat-input', '55');
    type('manual-lon-input', '-1');
    fireEvent.click(byId('location-add-submit'));

    expectFormHeld(byId('location-add-panel'));

    expect(byId('manual-name-input')).toHaveValue('Spot');
  });

  it('keeps the Add button focused through a refusal', async () => {
    view();
    await openAdd();
    const button = byId('location-add-submit');
    fireEvent.click(button);

    await expectRefusalKeepsFocus(button, () => save.reject(REFUSAL));
  });

  it('is not sent again after leaving the tab and coming back', async () => {
    const first = view();
    await openAdd();
    fireEvent.click(byId('location-add-submit'));
    first.unmount();

    view();
    await openAdd();
    const button = byId('location-add-submit');
    expect(button).toHaveTextContent('Adding…');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(addLocation).toHaveBeenCalledTimes(1);
    expect(byId('place-name-input')).not.toHaveAttribute('readonly');

    await act(async () => { save.resolve({ id: 99, name: 'Latrigg' }); });
    await waitFor(() => expect(button).toHaveTextContent('Add location'));
    expect(button).not.toHaveAttribute('aria-disabled');
  });
});

/** Sends an add, then leaves the tab for another one, taking the view with it. */
async function addThenLeave() {
  const first = view();
  await openAdd();
  fireEvent.click(byId('location-add-submit'));
  first.unmount();
}

const LATRIGG = { ...FULL_PLACE, id: 99, name: 'Added one' };

/** Answers the add that is out. */
const answer = () => act(async () => { save.resolve({ id: 99, name: 'Added one' }); });

describe('an add left behind by leaving the tab', () => {
  it('is no longer out once the server has answered, even while the list re-read hangs', async () => {
    const first = view();
    await openAdd();
    fireEvent.click(byId('location-add-submit'));
    fetchLocations.mockReturnValueOnce(new Promise(() => {}));
    await answer();
    first.unmount();

    view();
    await openAdd();

    expect(byId('location-add-submit')).toHaveTextContent('Add location');
    expect(byId('location-add-submit')).not.toHaveAttribute('aria-disabled');
  });

  it('leaves the form filled in on return alone when it answers, and the list gains the place', async () => {
    await addThenLeave();
    view();
    await openAdd();
    type('place-name-input', 'Two');
    fetchLocations.mockResolvedValue([FULL_PLACE, LATRIGG]);
    fetchAreas.mockClear();

    await answer();

    expect(byId('place-name-input')).toHaveValue('Two');
    expect(window.location.hash).not.toContain('99');
    await screen.findByTestId('locations-row-99');
    // The add may have put it in a sub-region, so the areas are read again too.
    // Once by the form left behind, once by this view.
    await waitFor(() => expect(fetchAreas).toHaveBeenCalledTimes(2));
  });

  it('does not bring the admin back from the tab they went to', async () => {
    await addThenLeave();
    window.location.hash = '#manage/users';

    await answer();

    expect(window.location.hash).toBe('#manage/users');
  });

  it('re-reads nothing extra for the form that sent it', async () => {
    view();
    await openAdd();
    fireEvent.click(byId('location-add-submit'));
    fetchLocations.mockClear();

    await answer();

    await waitFor(() => expect(window.location.hash).toBe('#manage/locations/99'));
    expect(fetchLocations).toHaveBeenCalledTimes(1);
  });

  it('still selects the new location under StrictMode, which runs every clean-up once on mount', async () => {
    fetchLocations.mockResolvedValueOnce([FULL_PLACE]).mockResolvedValue([FULL_PLACE, LATRIGG]);
    render(<StrictMode><LocationManagementView onLocationsChanged={() => {}} /></StrictMode>);
    await openAdd();
    fireEvent.click(byId('location-add-submit'));

    await answer();

    await waitFor(() => expect(window.location.hash).toBe('#manage/locations/99'));
  });
});

describe('an edit save that times out', () => {
  it('does not say it failed, since the server may still save', async () => {
    await saveEdit();

    await act(async () => { save.reject(Object.assign(new Error('timeout of 90000ms exceeded'), { code: 'ECONNABORTED' })); });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Saving took too long, so your changes may have been saved. '
        + 'Reload the page, then check the location before saving again.',
    );
    expect(byId('location-edit-name')).not.toHaveAttribute('readonly');
  });
});

describe('Cancel while saving', () => {
  it('looks as unusable as it is, on both forms', async () => {
    await saveEdit();
    expect(byId('location-edit-cancel')).toBeDisabled();
    expect(byId('location-edit-cancel')).toHaveClass('disabled:opacity-50');
    await act(async () => { save.reject(REFUSAL); });
    fireEvent.click(byId('location-edit-cancel'));
    save = deferred();
    addLocation.mockReturnValue(save.promise);
    await openAdd();
    fireEvent.click(byId('location-add-submit'));
    expect(byId('location-add-cancel')).toHaveClass('disabled:opacity-50');
  });
});
