import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import RegionManagementView from '../components/RegionManagementView.jsx';
import LocationManagementView from '../components/LocationManagementView.jsx';
import TravelDaysView from '../components/TravelDaysView.jsx';
import { fetchTravelDays, addTravelDay } from '../api/travelDayApi.js';
import { fetchRegions, addRegion } from '../api/regionApi.js';
import { fetchLocations, addLocation, geocodePlace, enrichLocation } from '../api/forecastApi.js';
import { fetchAreas, fetchUncoveredLocations, fetchLocationAliases } from '../api/areaApi.js';
import { fetchUnroutableLocations } from '../api/driveTimesAdminApi.js';
import {
  installAddressBrowser, uninstallAddressBrowser, pass, land, closing,
} from './addressBrowser.js';

// The list-and-panel views change the panel and the address in one press: held back after a closing dialog, neither
// moves until both can, so the screen is never left half changed.

vi.mock('../api/locationNotesApi', async () => (await import('./locationManagementMocks.js')).locationNotesApiMock());
vi.mock('../api/regionApi.js');
vi.mock('../api/forecastApi.js');
vi.mock('../api/areaApi.js');
vi.mock('../api/tideApi.js');
vi.mock('../api/travelDayApi.js');
vi.mock('../api/driveTimesAdminApi.js');
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));

const place = (id, name) => ({
  id, name, lat: 55, lon: -1.5, enabled: true, solarEventType: ['SUNRISE'], locationType: ['LANDSCAPE'], tideType: [],
  region: null, consecutiveFailures: 0,
});
const REGIONS = [{ id: 1, name: 'Alpha', enabled: true }, { id: 2, name: 'Beta', enabled: true }];
const PLACES = [place(1, 'Alnmouth'), place(2, 'Bamburgh')];

const TRIPS = [
  { id: 1, startDate: '2026-11-04', endDate: '2026-11-06', note: null },
  { id: 2, startDate: '2026-11-10', endDate: '2026-11-10', note: null },
];

const panel = (name) => screen.queryByRole('complementary', { name });
const row = (name) => screen.getByRole('button', { name: new RegExp(`^${name},`) });
const button = (name) => screen.getByRole('button', { name });

let browser;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-11-02T10:00:00Z') });
  vi.clearAllMocks();
  fetchTravelDays.mockResolvedValue(TRIPS);
  fetchRegions.mockResolvedValue(REGIONS);
  fetchLocations.mockResolvedValue(PLACES);
  fetchAreas.mockResolvedValue([]);
  fetchUncoveredLocations.mockResolvedValue([]);
  fetchLocationAliases.mockResolvedValue([]);
  fetchUnroutableLocations.mockResolvedValue([]);
  browser = installAddressBrowser({ navigation: true });
});

afterEach(() => {
  uninstallAddressBrowser();
  vi.useRealTimers();
});

/** The Add region form, filled and ready to save; {@code answer} lets the save answer. */
async function regionAddForm() {
  let resolve;
  addRegion.mockReturnValue(new Promise((done) => { resolve = done; }));
  await mount(RegionManagementView, 'manage/regions');
  fireEvent.click(button('Add region'));
  fireEvent.change(screen.getByRole('textbox', { name: /name/i }), { target: { value: 'Delta' } });
  return {
    save: () => fireEvent.click(screen.getByTestId('save-region-btn')),
    answer: () => resolve({ id: 3, name: 'Delta', enabled: true }),
  };
}

/** The Add location form, geocoded and ready to submit; {@code answer} lets the save answer. */
async function locationAddForm() {
  let resolve;
  addLocation.mockReturnValue(new Promise((done) => { resolve = done; }));
  geocodePlace.mockResolvedValue({ lat: 54.6, lon: -3.1, displayName: 'Latrigg' });
  enrichLocation.mockResolvedValue({});
  await mount(LocationManagementView, 'manage/locations');
  fireEvent.click(button('Add location'));
  fireEvent.change(screen.getByTestId('place-name-input'), { target: { value: 'Latrigg' } });
  fireEvent.click(screen.getByTestId('geocode-btn'));
  await pass(0);
  return {
    save: () => fireEvent.click(screen.getByTestId('location-add-submit')),
    answer: () => resolve(place(3, 'Latrigg')),
  };
}

/** The view at `hash`, read. */
async function mount(View, hash) {
  act(() => { window.location.hash = hash; });
  await pass(0);
  render(<View onLocationsChanged={() => {}} />);
  await pass(50);
}

const VIEWS = [
  { what: 'Regions', View: RegionManagementView, hash: 'manage/regions/1', open: 'Region Alpha', other: 'Beta',
    next: 'Region Beta', add: 'Add region' },
  { what: 'Locations', View: LocationManagementView, hash: 'manage/locations/1', open: 'Location Alnmouth',
    other: 'Bamburgh', next: 'Location Bamburgh', add: 'Add location' },
  { what: 'Travel days', View: TravelDaysView, hash: 'manage/traveldays/1', open: 'Wed 4 Nov → Fri 6 Nov range',
    other: 'Tue 10 Nov', next: 'Tue 10 Nov range', add: 'Add travel days', addButton: 'Add range' },
];

/** A form open in the panel, and a press that leaves it: the form must stay until the address can move. */
const FORMS = [
  { from: 'Regions, editing, the panel closed', View: RegionManagementView, hash: 'manage/regions/1',
    enter: () => fireEvent.click(button(/^Edit/)), press: () => fireEvent.click(button(/^Close /)) },
  { from: 'Regions, editing, another row opened', View: RegionManagementView, hash: 'manage/regions/1',
    enter: () => fireEvent.click(button(/^Edit/)), press: () => fireEvent.click(row('Beta')) },
  { from: 'Locations, editing, the panel closed', View: LocationManagementView, hash: 'manage/locations/1',
    enter: () => fireEvent.click(button(/^Edit/)), press: () => fireEvent.click(button(/^Close /)) },
  { from: 'Locations, adding, a row opened', View: LocationManagementView, hash: 'manage/locations',
    enter: () => fireEvent.click(button('Add location')), press: () => fireEvent.click(row('Bamburgh')) },
  { from: 'Travel days, editing, the panel closed', View: TravelDaysView, hash: 'manage/traveldays/1',
    enter: () => fireEvent.click(button(/^Edit/)), press: () => fireEvent.click(button(/^Close /)) },
  { from: 'Travel days, editing, another row opened', View: TravelDaysView, hash: 'manage/traveldays/1',
    enter: () => fireEvent.click(button(/^Edit/)), press: () => fireEvent.click(row('Tue 10 Nov')) },
  { from: 'Travel days, adding, a row opened', View: TravelDaysView, hash: 'manage/traveldays',
    enter: () => fireEvent.click(button('Add range')), press: () => fireEvent.click(row('Tue 10 Nov')) },
];

describe.each(VIEWS)('$what, pressed while a dialog is being taken off', ({
  View, hash, open, other, next, add, addButton = add,
}) => {
  it.each([
    ['opening another row', () => fireEvent.click(row(other)), () => expect(panel(next)).not.toBeNull()],
    ['closing the panel', () => fireEvent.click(button(/^Close /)), () => expect(panel(open)).toBeNull()],
    ['starting to add', () => fireEvent.click(button(addButton)), () => expect(panel(add)).not.toBeNull()],
  ])('changes nothing until the address can go too: %s', async (_name, press, done) => {
    await mount(View, hash);
    await closing();

    act(() => press());

    expect(window.location.hash).toBe(`#${hash}`);
    expect(panel(open)).not.toBeNull();
    expect(panel(next)).toBeNull();
    expect(panel(add)).toBeNull();

    await land(browser);

    done();
  });
});

describe('a form in the panel, left while a dialog is being taken off', () => {
  it.each(FORMS)('stays until the address can go too: $from', async ({ View, hash, enter, press }) => {
    await mount(View, hash);
    act(() => enter());
    await pass(0);
    await closing();
    const cancel = () => screen.queryByRole('button', { name: 'Cancel' });
    expect(cancel()).not.toBeNull();

    act(() => press());

    expect(cancel()).not.toBeNull();

    await land(browser);

    expect(cancel()).toBeNull();
  });
});

/** The Add travel days form, filled and ready to save; {@code answer} lets the save answer. */
async function travelAddForm() {
  let resolve;
  addTravelDay.mockReturnValue(new Promise((done) => { resolve = done; }));
  await mount(TravelDaysView, 'manage/traveldays');
  fireEvent.click(button('Add range'));
  fireEvent.change(screen.getByTestId('travel-day-start'), { target: { value: '2026-11-18' } });
  fireEvent.change(screen.getByTestId('travel-day-end'), { target: { value: '2026-11-19' } });
  const made = { id: 3, startDate: '2026-11-18', endDate: '2026-11-19', note: null };
  return {
    save: () => fireEvent.click(screen.getByTestId('travel-day-add')),
    answer: () => {
      fetchTravelDays.mockResolvedValue([made, ...TRIPS]);
      resolve(made);
    },
  };
}

describe('a save that answers while a dialog is being taken off', () => {
  it.each([
    ['region', regionAddForm, 'Add region', '#manage/regions', '#manage/regions/3'],
    ['location', locationAddForm, 'Add location', '#manage/locations', '#manage/locations/3'],
  ])('opens the new %s once the address can go too', async (_what, addForm, form, before, after) => {
    const { save, answer } = await addForm();
    save();
    await pass(0);
    await closing();

    await act(async () => { answer(); });
    await pass(0);

    expect(window.location.hash).toBe(before);
    expect(panel(form)).not.toBeNull();

    await land(browser);

    expect(window.location.hash).toBe(after);
    expect(panel(form)).toBeNull();
  });
});

describe('a save that answers after the reader has pressed somewhere else', () => {
  /** Saves the form on screen, presses the other row while a dialog is being taken off, then lets the save answer. */
  async function rowPressedThenAnswered(save, other, answer) {
    save();
    await pass(0);
    await closing();
    fireEvent.click(row(other));
    await act(async () => { answer(); });
    await pass(0);
    await land(browser);
  }

  it.each([
    ['region', regionAddForm, 'Beta', '#manage/regions/2', 'Delta'],
    ['location', locationAddForm, 'Bamburgh', '#manage/locations/2', 'Latrigg'],
    ['range', travelAddForm, 'Tue 10 Nov', '#manage/traveldays/2', 'Wed 18 Nov → Thu 19 Nov'],
  ])('leaves the reader on the %s pressed, with the new one in the list', async (_what, addForm, other, address, added) => {
    const { save, answer } = await addForm();

    await rowPressedThenAnswered(save, other, answer);

    expect(window.location.hash).toBe(address);
    expect(row(added)).toBeInTheDocument();
  });

  it('leaves a pressed row open when a filter change closes the one before it', async () => {
    await mount(LocationManagementView, 'manage/locations/1');
    await closing();

    fireEvent.click(row('Bamburgh'));
    fireEvent.change(screen.getByTestId('locations-search'), { target: { value: 'Bam' } });
    await land(browser);

    expect(window.location.hash).toBe('#manage/locations/2');
  });
});
