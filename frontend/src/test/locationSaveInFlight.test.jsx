/**
 * A save that outlives its form, and what follows a good save (docs/engineering/reference/platform.md, Locations):
 * a late refusal is said with the place's name, one save per place at a time, and a re-read that fails never turns a
 * good save into a refusal. Also the message and focus the Add and Edit forms owe the reader.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import LocationManagementView from '../components/LocationManagementView.jsx';
import { forgetPlaceWrites } from '../utils/placeWrites.js';
import { READ_LIMIT_MS } from '../utils/readInTime.js';
import { FULL_PLACE, deferred, openEdit } from './locationHookKit.js';

vi.mock('../api/forecastApi', async () => (await import('./locationManagementMocks.js')).forecastApiMock());
vi.mock('../api/regionApi', async () => (await import('./locationManagementMocks.js')).regionApiMock());
vi.mock('../api/areaApi', async () => (await import('./locationManagementMocks.js')).areaApiMock());
vi.mock('../api/tideApi', async () => (await import('./locationManagementMocks.js')).tideApiMock());
vi.mock('../api/driveTimesAdminApi', () => ({
  fetchUnroutableLocations: vi.fn(() => Promise.resolve([])), fetchDrivePointPlaces: vi.fn(),
}));

import { fetchLocations, updateLocation, addLocation } from '../api/forecastApi';
import { fetchRegions } from '../api/regionApi';
import { fetchAreas, fetchUncoveredLocations, fetchLocationAliases, setLocationAliases } from '../api/areaApi';
import { fetchTideStats } from '../api/tideApi';
import { fetchDrivePointPlaces } from '../api/driveTimesAdminApi';

const OTHER = { ...FULL_PLACE, id: 10, name: 'Skiddaw' };
const REFUSAL = { response: { status: 400, data: { error: 'No.' } } };
const TIMEOUT = { code: 'ECONNABORTED' };

let save;
let scrolled;

beforeEach(() => {
  vi.clearAllMocks();
  window.location.hash = '';
  scrolled = vi.fn();
  window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() { scrolled(this.dataset.testid); };
  save = deferred();
  updateLocation.mockReturnValue(save.promise);
  addLocation.mockReturnValue(save.promise);
  fetchLocations.mockResolvedValue([FULL_PLACE, OTHER]);
  fetchRegions.mockResolvedValue([{ id: 2, name: 'Lakes', enabled: true }]);
  fetchAreas.mockResolvedValue([]);
  fetchUncoveredLocations.mockResolvedValue([]);
  fetchLocationAliases.mockResolvedValue({ 9: ['Fell'] });
  setLocationAliases.mockResolvedValue([]);
  fetchTideStats.mockResolvedValue(null);
});

// A save left pending would leave the add marked as out for the next test.
afterEach(async () => {
  delete window.HTMLElement.prototype.scrollIntoView;
  await act(async () => {
    save.resolve({ id: 99, name: 'Latrigg' });
    await save.promise.catch(() => {});
  });
});

const view = (onLocationsChanged = () => {}) => render(<LocationManagementView onLocationsChanged={onLocationsChanged} />);
const byId = (id) => screen.getByTestId(id);
const type = (id, value) => fireEvent.change(byId(id), { target: { value } });
const press = (id) => fireEvent.click(byId(id));
const settle = async (how, value) => { await act(async () => { save[how](value); await save.promise.catch(() => {}); }); };
const notices = () => screen.queryAllByTestId('place-notice').map((node) => node.textContent);

/** Opens the edit form of place 9, loaded, renames it and presses Save. */
async function saveEdit(onLocationsChanged) {
  const utils = view(onLocationsChanged);
  await openEdit(9);
  await waitFor(() => expect(byId('location-edit-aliases')).toHaveValue('Fell'));
  type('location-edit-name', 'Latrigg Fell');
  press('location-edit-save');
  return utils;
}

/** Opens Add location on manual coordinates, filled in. */
async function fillAdd() {
  fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
  press('manual-entry-btn');
  type('manual-name-input', 'Barrow');
  type('manual-lat-input', '54.5');
  type('manual-lon-input', '-3.2');
}

/** The ways a reader leaves the form while its save is out. */
const LEAVE = {
  'pressing another row': () => press('locations-row-10'),
  'filtering the row out': () => fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Skiddaw' } }),
  'closing the panel': () => press('location-panel-close'),
};

describe('a location save that outlives its form', () => {
  it.each(Object.keys(LEAVE))('says the refusal, with the place, after %s', async (way) => {
    await saveEdit();
    LEAVE[way]();
    await settle('reject', REFUSAL);
    await waitFor(() => expect(notices()).toEqual(['Changes to Latrigg were not saved: No.']));
    expect(screen.getByRole('alert')).toContainElement(screen.getByTestId('place-notice'));
  });

  it('says the refusal to a view opened after the tab was left', async () => {
    const { unmount } = await saveEdit();
    unmount();
    view();
    await settle('reject', REFUSAL);
    await waitFor(() => expect(notices()).toEqual(['Changes to Latrigg were not saved: No.']));
  });

  it('reads the list again when an earlier view\'s save answers', async () => {
    const { unmount } = await saveEdit();
    unmount();
    view();
    await screen.findByTestId('locations-row-9');
    fetchLocations.mockResolvedValue([{ ...FULL_PLACE, name: 'Latrigg Fell' }, OTHER]);
    await settle('resolve', {});
    await waitFor(() => expect(byId('locations-row-9')).toHaveTextContent('Latrigg Fell'));
  });

  it('says only the other names were not saved when the reader has gone', async () => {
    setLocationAliases.mockRejectedValue({ response: { data: { error: 'Used.' } } });
    view();
    await openEdit(9);
    await waitFor(() => expect(byId('location-edit-aliases')).toHaveValue('Fell'));
    type('location-edit-aliases', 'Other');
    press('location-edit-save');
    press('locations-row-10');
    await settle('resolve', {});
    await waitFor(() => expect(notices()).toEqual(['Latrigg was saved, but its other names were not: Used.']));
  });

  it('says nothing for a good save the reader has left', async () => {
    await saveEdit();
    press('locations-row-10');
    await settle('resolve', {});
    expect(notices()).toEqual([]);
  });

  it('keeps the refusal under the form, not in the notices, while the form is still there', async () => {
    await saveEdit();
    await settle('reject', REFUSAL);
    expect(await screen.findByTestId('location-edit-error')).toHaveTextContent('No.');
    expect(notices()).toEqual([]);
  });

  it('drops the notice when the same place is saved again', async () => {
    await saveEdit();
    press('locations-row-10');
    await settle('reject', REFUSAL);
    await waitFor(() => expect(notices()).toHaveLength(1));
    updateLocation.mockReturnValue(new Promise(() => {}));
    await openEdit(9);
    press('location-edit-save');
    expect(notices()).toEqual([]);
  });

  it('forgets a refusal already said, at sign-out', async () => {
    await saveEdit();
    press('locations-row-10');
    await settle('reject', REFUSAL);
    await waitFor(() => expect(notices()).toHaveLength(1));
    act(() => forgetPlaceWrites());
    expect(notices()).toEqual([]);
  });

  it('forgets the save and its refusal at sign-out', async () => {
    await saveEdit();
    press('locations-row-10');
    act(() => forgetPlaceWrites());
    await settle('reject', REFUSAL);
    expect(notices()).toEqual([]);
  });

  it.each([
    ['a refusal', REFUSAL, 'Barrow was not added: No.'],
    ['a timeout', TIMEOUT, 'Barrow: Saving took too long, so this location may still have been added. '
      + 'Check the list before adding it again.'],
    ['a lost connection', { request: {} }, 'Barrow: No answer came back, so it may have been added. '
      + 'Reload the page, then check before adding it again.'],
  ])('says %s of an add whose form was left, and drops it when Add is opened again', async (_, failure, sentence) => {
    view();
    await fillAdd();
    press('location-add-submit');
    press('locations-row-10');
    await settle('reject', failure);
    await waitFor(() => expect(notices()).toEqual([sentence]));
    fireEvent.click(screen.getByRole('button', { name: 'Add location' }));
    expect(notices()).toEqual([]);
  });
});

describe('one save per place at a time', () => {
  async function reopen() {
    await saveEdit();
    press('location-panel-close');
    await openEdit(9);
  }

  it('holds the reopened form on what was sent, and sends nothing more', async () => {
    await reopen();
    expect(byId('location-edit-name')).toHaveValue('Latrigg Fell');
    expect(byId('location-edit-save')).toHaveTextContent('Saving…');
    press('location-edit-save');
    expect(updateLocation).toHaveBeenCalledTimes(1);
  });

  it('closes the reopened form when the save lands', async () => {
    await reopen();
    await settle('resolve', {});
    await waitFor(() => expect(screen.queryByTestId('location-edit-panel')).not.toBeInTheDocument());
    expect(notices()).toEqual([]);
  });

  it('gives the reopened form the refusal, ready to try again', async () => {
    await reopen();
    await settle('reject', REFUSAL);
    expect(await screen.findByTestId('location-edit-error')).toHaveTextContent('No.');
    expect(byId('location-edit-save')).not.toHaveAttribute('aria-disabled');
    expect(notices()).toEqual([]);
  });
});

describe('a good save is a saved one, whatever becomes of the re-read', () => {
  const STALE = 'Latrigg Fell was saved, but this list couldn\'t be refreshed. Reload the page before editing it again.';
  const hang = () => new Promise(() => {});
  const fail = () => Promise.reject(new Error('down'));

  /** Past the limit of each re-read that follows a save. */
  const wait = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(2 * READ_LIMIT_MS); }); };

  afterEach(() => { vi.useRealTimers(); });

  it.each([
    ['the list fails', fetchLocations, fail],
    ['the areas fail', fetchAreas, fail],
    ['the list never comes back', fetchLocations, hang],
    ['the areas never come back', fetchAreas, hang],
  ])('closes the edit form and says so when %s', async (_, read, broken) => {
    await saveEdit();
    read.mockImplementation(broken);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await settle('resolve', {});
    await wait();
    expect(screen.queryByTestId('location-edit-panel')).not.toBeInTheDocument();
    expect(notices()).toEqual([STALE.replace('Latrigg Fell', 'Latrigg')]);
    expect(updateLocation).toHaveBeenCalledTimes(1);
  });

  it('drops that notice when the place is saved again', async () => {
    await saveEdit();
    fetchLocations.mockImplementation(fail);
    await settle('resolve', {});
    await waitFor(() => expect(notices()).toHaveLength(1));
    updateLocation.mockReturnValue(new Promise(() => {}));
    await openEdit(9);
    press('location-edit-save');
    expect(notices()).toEqual([]);
  });

  it('adds the place and closes the form when the list never comes back', async () => {
    view();
    await fillAdd();
    press('location-add-submit');
    fetchLocations.mockImplementation(hang);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await settle('resolve', { id: 99, name: 'Barrow', lat: 54.5, lon: -3.2, enabled: true });
    await wait();
    expect(screen.queryByTestId('location-add-panel')).not.toBeInTheDocument();
    expect(window.location.hash).toBe('#manage/locations/99');
    expect(addLocation).toHaveBeenCalledTimes(1);
  });
});

describe('what an earlier view\'s save makes the next one read again', () => {
  it('reads the areas and the other names again as well as the list', async () => {
    const { unmount } = await saveEdit();
    unmount();
    view();
    await screen.findByTestId('locations-row-9');
    await waitFor(() => expect(fetchLocationAliases).toHaveBeenCalledTimes(2));
    const areas = fetchAreas.mock.calls.length;
    await settle('resolve', {});
    await waitFor(() => expect(fetchLocationAliases).toHaveBeenCalledTimes(3));
    // Once for the save itself, once for the view now on screen.
    expect(fetchAreas).toHaveBeenCalledTimes(areas + 2);
  });

  it.each([
    ['says so when the other names cannot be read again', () => Promise.reject(new Error('down')), [
      'Latrigg was saved, but this list couldn\'t be refreshed. Reload the page before editing it again.',
    ]],
    ['takes an empty answer as no other names', () => Promise.resolve(null), []],
  ])('%s', async (_, answer, said) => {
    const { unmount } = await saveEdit();
    unmount();
    view();
    await waitFor(() => expect(fetchLocationAliases).toHaveBeenCalledTimes(2));
    fetchLocationAliases.mockImplementation(answer);
    await settle('resolve', {});
    await waitFor(() => expect(fetchLocationAliases).toHaveBeenCalledTimes(3));
    await act(async () => {});
    expect(notices()).toEqual(said);
  });

  it('reads nothing again for a view that has gone too', async () => {
    const first = await saveEdit();
    first.unmount();
    const second = view();
    await screen.findByTestId('locations-row-9');
    await waitFor(() => expect(fetchLocationAliases).toHaveBeenCalledTimes(2));
    second.unmount();
    await settle('resolve', {});
    expect(fetchLocationAliases).toHaveBeenCalledTimes(2);
  });
});

describe('a write that got no answer', () => {
  const LOST = { request: {}, code: 'ERR_NETWORK' };

  it.each([['timed out', TIMEOUT], ['lost the connection', LOST]])(
    'says an edit that %s may have been saved',
    async (_, failure) => {
      await saveEdit();
      press('locations-row-10');
      await settle('reject', failure);
      await waitFor(() => expect(notices()).toEqual(['Latrigg: No answer came back, so your changes may have been '
        + 'saved. Reload the page, then check before saving again.']));
    },
  );

  it.each([
    ['timed out, the reader gone', TIMEOUT, true, 'Latrigg was saved, but its other names may not have been. '
      + 'Reload the page and check them.'],
    ['was refused with no sentence, the reader gone', { response: { data: {} } }, true,
      'Latrigg was saved, but its other names were not.'],
    ['timed out, the form still open', TIMEOUT, false, 'Location saved; its other names may not have been'],
  ])('words other names whose write %s', async (_, failure, leave, sentence) => {
    setLocationAliases.mockRejectedValue(failure);
    view();
    await openEdit(9);
    await waitFor(() => expect(byId('location-edit-aliases')).toHaveValue('Fell'));
    type('location-edit-aliases', 'Other');
    press('location-edit-save');
    if (leave) press('locations-row-10');
    await settle('resolve', {});
    const said = () => (leave ? notices()[0] : byId('location-edit-error').textContent);
    await waitFor(() => expect(said()).toContain(sentence));
  });

  it('says a timed-out add once, under the form that is still open', async () => {
    view();
    await fillAdd();
    press('location-add-submit');
    await settle('reject', TIMEOUT);
    expect(await screen.findByTestId('location-add-error')).toHaveTextContent('may still have been added');
    expect(notices()).toEqual([]);
  });

  it('drops the notice of an add left behind when the same name is added again', async () => {
    const { unmount } = view();
    await fillAdd();
    press('location-add-submit');
    unmount();
    // Opened again while the first add is still out: its notice arrives over this form.
    view();
    await fillAdd();
    await settle('reject', REFUSAL);
    await waitFor(() => expect(notices()).toHaveLength(1));
    const second = deferred();
    addLocation.mockReturnValue(second.promise);
    press('location-add-submit');
    expect(notices()).toEqual([]);
    await act(async () => { second.resolve({ id: 99, name: 'Barrow' }); });
  });
});

describe('the message under a form', () => {
  it('is brought into view, clear of the pinned footer, when an add is refused', async () => {
    view();
    await fillAdd();
    press('location-add-submit');
    await settle('reject', REFUSAL);
    const message = await screen.findByTestId('location-add-error');
    expect(message).toHaveClass('max-[639px]:scroll-mb-24', 'max-[639px]:scroll-mt-16');
    expect(scrolled).toHaveBeenCalledWith('location-add-error');
  });

  it('is not scrolled to again while the message stays the same', async () => {
    view();
    await fillAdd();
    press('location-add-submit');
    await settle('reject', REFUSAL);
    await screen.findByTestId('location-add-error');
    scrolled.mockClear();
    type('manual-name-input', 'Barrow Fell');
    expect(scrolled).not.toHaveBeenCalled();
  });
});

describe('where focus goes when the pressed control is removed', () => {
  it.each([
    ['Enter coordinates instead', [], 'manual-entry-btn', 'manual-name-input'],
    ['Back to place lookup', ['manual-entry-btn'], 'back-to-geocode-btn', 'place-name-input'],
  ])('goes to the first field of what %s shows', async (_, first, button, field) => {
    view();
    fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
    first.forEach(press);
    byId(button).focus();
    press(button);
    expect(document.activeElement).toBe(byId(field));
  });

  it('leaves focus alone when the reader has it elsewhere', async () => {
    view();
    fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
    byId('location-add-cancel').focus();
    press('manual-entry-btn');
    expect(document.activeElement).toBe(byId('location-add-cancel'));
  });

  async function openDrivePoint() {
    fetchDrivePointPlaces.mockResolvedValue([{ name: 'Braithwaite', lat: 54.6, lon: -3.2, distanceKm: 1 }]);
    view();
    await openEdit(9);
    type('location-edit-drive-point-query', 'Braith');
    press('location-edit-drive-point-lookup');
    return screen.findByTestId('location-edit-drive-point-result-0');
  }

  it('goes to Clear after a drive point is picked, and to the query box after it is cleared', async () => {
    const result = await openDrivePoint();
    result.focus();
    fireEvent.click(result);
    expect(document.activeElement).toBe(byId('location-edit-drive-point-clear'));
    press('location-edit-drive-point-clear');
    expect(document.activeElement).toBe(byId('location-edit-drive-point-query'));
  });

  it('is not moved off a field the reader is in when a drive point is picked', async () => {
    const result = await openDrivePoint();
    byId('location-edit-name').focus();
    fireEvent.click(result);
    expect(document.activeElement).toBe(byId('location-edit-name'));
  });

  it('keeps focus on Look up, and sends one lookup, while the places are being fetched', async () => {
    fetchDrivePointPlaces.mockReturnValue(new Promise(() => {}));
    view();
    await openEdit(9);
    type('location-edit-drive-point-query', 'Braith');
    const button = byId('location-edit-drive-point-lookup');
    button.focus();
    press('location-edit-drive-point-lookup');
    press('location-edit-drive-point-lookup');
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(document.activeElement).toBe(button);
    expect(fetchDrivePointPlaces).toHaveBeenCalledTimes(1);
  });

  it('moves no focus when the point is dropped later for another reason', async () => {
    fetchDrivePointPlaces.mockResolvedValue([{ name: 'Braithwaite', lat: 54.6, lon: -3.2, distanceKm: 1 }]);
    view();
    fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
    press('manual-entry-btn');
    type('manual-lat-input', '54.5');
    type('manual-lon-input', '-3.2');
    type('location-add-drive-point-query', 'Braith');
    press('location-add-drive-point-lookup');
    fireEvent.click(await screen.findByTestId('location-add-drive-point-result-0'));
    act(() => document.activeElement.blur());
    type('manual-lat-input', '54.7');
    expect(document.activeElement).toBe(document.body);
  });
});
