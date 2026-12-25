/**
 * While a save or an add is out the form does not change (docs/engineering/reference/platform.md, Locations): the
 * fields are read-only or `aria-disabled`, nothing is `disabled` under the keyboard, and one add is out at a time
 * even across leaving the tab.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import LocationManagementView from '../components/LocationManagementView.jsx';
import {
  FULL_PLACE, deferred, formControls, formSnapshot, isHeldControl, openEdit, pokeControls,
} from './locationHookKit.js';

vi.mock('../api/forecastApi', async () => (await import('./locationManagementMocks.js')).forecastApiMock());
vi.mock('../api/regionApi', async () => (await import('./locationManagementMocks.js')).regionApiMock());
vi.mock('../api/areaApi', async () => (await import('./locationManagementMocks.js')).areaApiMock());
vi.mock('../api/tideApi', async () => (await import('./locationManagementMocks.js')).tideApiMock());
vi.mock('../api/driveTimesAdminApi', async () => (await import('./locationManagementMocks.js')).driveTimesAdminApiMock());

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
    const panel = byId('location-edit-panel');
    const controls = formControls(panel);
    const before = formSnapshot(panel);
    expect(controls.filter((el) => !isHeldControl(el)).map((el) => el.outerHTML)).toEqual([]);

    pokeControls(controls);

    expect(formSnapshot(panel)).toEqual(before);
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
    const button = byId('location-edit-save');
    button.focus();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();

    await act(async () => { save.reject(REFUSAL); });

    expect(button).toHaveFocus();
    expect(button).not.toHaveAttribute('aria-disabled');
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
    const panel = byId('location-add-panel');
    const controls = formControls(panel);
    const before = formSnapshot(panel);
    expect(controls.filter((el) => !isHeldControl(el)).map((el) => el.outerHTML)).toEqual([]);

    pokeControls(controls);

    expect(formSnapshot(panel)).toEqual(before);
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

    const panel = byId('location-add-panel');
    const before = formSnapshot(panel);
    expect(formControls(panel).filter((el) => !isHeldControl(el))).toEqual([]);
    pokeControls(formControls(panel));
    expect(formSnapshot(panel)).toEqual(before);
    expect(byId('manual-name-input')).toHaveValue('Spot');
  });

  it('keeps the Add button focused through a refusal', async () => {
    view();
    await openAdd();
    const button = byId('location-add-submit');
    fireEvent.click(button);
    button.focus();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();

    await act(async () => { save.reject(REFUSAL); });

    expect(button).toHaveFocus();
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(screen.getByRole('alert')).toHaveTextContent('No.');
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
