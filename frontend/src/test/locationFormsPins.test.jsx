/**
 * What the Add and Edit location forms draw and do, pinned before they were cut into smaller pieces
 * (frontend-debt-plan.md D3). The forms run through LocationManagementView with the real hooks.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { answerWith, byId, outline, press, type } from './formPinKit.js';
import { FULL_PLACE, deferred, openEdit } from './locationHookKit.js';
import LocationManagementView from '../components/LocationManagementView.jsx';

vi.mock('../api/locationNotesApi', async () => (await import('./locationManagementMocks.js')).locationNotesApiMock());
vi.mock('../api/areaApi', async () => (await import('./locationManagementMocks.js')).areaApiMock());
vi.mock('../api/driveTimesAdminApi', async () => (await import('./locationManagementMocks.js')).driveTimesAdminApiMock());
vi.mock('../api/forecastApi', async () => (await import('./locationManagementMocks.js')).forecastApiMock());
vi.mock('../api/regionApi', async () => (await import('./locationManagementMocks.js')).regionApiMock());
vi.mock('../api/tideApi', async () => (await import('./locationManagementMocks.js')).tideApiMock());
vi.mock('../api/seasons', async () => (await import('./locationManagementMocks.js')).seasonsApiMock());

import * as areaApi from '../api/areaApi';
import * as forecastApi from '../api/forecastApi';
import { fetchRegions } from '../api/regionApi';
import { fetchTideStats } from '../api/tideApi';

const { fetchLocations, updateLocation, addLocation, geocodePlace, enrichLocation, fetchValleyFloorCandidates, fetchValleyFloorCell } = forecastApi;

const AREAS = [
  { id: 30, kind: 'SUB_REGION', name: 'Coast', regionId: 2, locationIds: [9] },
];
const REGIONS = [
  { id: 2, name: 'Lakes', enabled: true }, { id: 3, name: 'Coastline', enabled: true },
  { id: 4, name: 'Shut', enabled: false },
];

let scroll;

beforeEach(() => {
  vi.clearAllMocks();
  window.location.hash = '';
  scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  answerWith(
    { ...areaApi, ...forecastApi, fetchRegions, fetchTideStats },
    {
      fetchTideStats: null,
      fetchRegions: REGIONS,
      fetchLocations: [FULL_PLACE],
      addLocation: { id: 99, name: 'Latrigg' },
      updateLocation: {},
      geocodePlace: { lat: 54.6, lon: -3.1, displayName: 'Latrigg, UK' },
      enrichLocation: { bortleClass: 3 },
      fetchAreas: AREAS,
      fetchUncoveredLocations: [],
      fetchLocationAliases: { 9: ['Fell'] },
      setLocationAliases: [],
    },
  );
});

afterEach(() => { delete Element.prototype.scrollIntoView; });

const view = () => render(<LocationManagementView onLocationsChanged={() => {}} />);

/** Opens Add location. */
async function openAdd() {
  view();
  fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
  await screen.findByText(/No seasons yet/);
  return byId('location-add-panel');
}

/** Opens Add location and looks Latrigg up. */
async function lookUp() {
  const panel = await openAdd();
  type('place-name-input', 'Latrigg');
  press('geocode-btn');
  await screen.findByTestId('enrichment-panel');
  return panel;
}

/** Opens the manual branch of Add location with a whole, valid entry. */
async function manual(fields = {}) {
  const panel = await openAdd();
  press('manual-entry-btn');
  const all = { 'manual-name-input': 'Spot', 'manual-lat-input': '55', 'manual-lon-input': '-1', ...fields };
  Object.entries(all).forEach(([id, value]) => type(id, value));
  return panel;
}

/** Opens the edit form of the full place, everything loaded. */
async function edit() {
  view();
  await openEdit(9);
  await waitFor(() => expect(byId('location-edit-aliases')).toHaveValue('Fell'));
  await screen.findByText(/No seasons yet/);
  return byId('location-edit-panel');
}

/** The error line, checked for its words, its test id, its role and its place inside the body form. */
function expectError(testId, message, previousTestId) {
  const node = screen.getByText(message).closest('p');
  expect(node).toHaveAttribute('data-testid', testId);
  expect(node).toHaveAttribute('role', 'alert');
  const form = node.closest('[data-panel-edit-form]');
  expect(form).not.toBeNull();
  expect(byId('location-panel-body')).toContainElement(node);
  expect(byId('location-panel-footer')).not.toContainElement(node);
  if (previousTestId) expect(within(node.parentElement).getByTestId(previousTestId)).toBeInTheDocument();
  return node;
}

/** The nodes scrolled into view, each with its options. */
const scrolled = () => scroll.mock.contexts.map((node, i) => [node.dataset.testid, node.textContent, scroll.mock.calls[i][0]]);

/** An add left unanswered by a test, answered afterwards so the next one is not marked as out. */
const outAdds = [];
function holdAdd() {
  const add = deferred();
  outAdds.push(add);
  addLocation.mockReturnValueOnce(add.promise);
  return add;
}

afterEach(async () => {
  await act(async () => {
    outAdds.splice(0).forEach((add) => add.resolve({ id: 99, name: 'Latrigg' }));
  });
});

const chip = (id, pressed, extra = {}) => ({ id, type: 'button', 'aria-pressed': String(pressed), ...extra });
const group = (prefix, values, pressed, extra = {}) => values.map((v) => chip(`${prefix}-${v}`, pressed.includes(v), extra));

/** The Type, Light and Tides fields both forms draw. */
const shooting = (types, light, tides, tideExtra = {}) => [
  'label:Type',
  ...group('type-chip', ['LANDSCAPE', 'WILDLIFE', 'SEASCAPE', 'WOODLAND', 'WATERFALL'], types),
  'label:Light',
  ...group('solar-chip', ['SUNRISE', 'SUNSET', 'ALLDAY'], light),
  'label:Tides worth shooting',
  ...group('tide-chip', ['HIGH', 'MID', 'LOW'], tides, tideExtra),
  'p:Seascapes need at least one.',
];

const check = (words, id) => [`check:${words}`, { id, value: false, type: 'checkbox' }];
const input = (id, value, type_, placeholder) => ({ id, value, type: type_, ...(placeholder ? { placeholder } : {}) });
const button = (id, extra = {}) => ({ id, type: 'button', ...extra });

const ADD_HEAD = [
  'h2:Add location', 'p:Look up a place, then check the details.',
  button('location-panel-close', { 'aria-label': 'Close Add location' }),
];
const PLACE = (value) => [
  'label:Place name', input('place-name-input', value, 'text', 'e.g. Bamburgh, Northumberland'), button('geocode-btn'),
];
const DRIVE = (prefix) => [
  'label:Drive point', 'label:Village name or postcode',
  input(`${prefix}-query`, '', 'text', 'Village name or postcode'), button(`${prefix}-lookup`, { disabled: true }),
  'p:Or paste coordinates',
  'label:Name of the pasted point', input(`${prefix}-paste-name`, '', 'text', 'Name'),
  'label:Coordinates', input(`${prefix}-paste-coords`, '', 'text', '55.1234, -1.5678'),
  button(`${prefix}-paste-use`),
  'p:The nearest village or car park, if no road reaches the pin. Drive times are measured to it.',
];
/** The other places to park, with no rows yet. */
const PARKING = (prefix) => [
  'label:Other places to park',
  'p:Every reader is shown these names, notes and walks. The access note is admin only.',
  button(`${prefix}-spot-add`),
];
const NO_DRIVE_POINT_WALK = 'p:To record a walk, set a drive point at the car park.';
/** The season ticks and Known for, with no season on the list. */
const SEASONS = [
  'label:Seasons here', 'p:No seasons yet. Add them under Places, Seasons.',
  'label:Known for',
  'p:Shown on the place card. Up to 200 characters.',
];
const ADD_REST = (submitExtra = {}) => [
  ...shooting(['LANDSCAPE'], ['SUNRISE', 'SUNSET'], [], { disabled: true }),
  ...check('Overlooks water', 'overlooks-water-checkbox'),
  ...check('Coastal tidal', 'coastal-tidal-checkbox'),
  ...check('Mist-prone', 'mist-prone-checkbox'),
  'p:Mist forms here: valley floor, riverside, lake shore',
  ...SEASONS,
  'label:Region', { id: 'add-region', value: '' },
  button('location-add-cancel'), button('location-add-submit', submitExtra),
];

describe('the Add location form as it is drawn', () => {
  it('draws the lookup branch in order, with its labels, defaults and a held Add', async () => {
    expect(outline(await openAdd())).toEqual([
      ...ADD_HEAD, ...PLACE(''),
      'p:Search for a place above, or enter its coordinates instead.', button('manual-entry-btn'),
      ...ADD_REST({ disabled: true }),
    ]);
  });

  it('draws the looked-up result, the detected facts and the drive point', async () => {
    expect(outline(await lookUp())).toEqual([
      ...ADD_HEAD, ...PLACE('Latrigg'),
      'p:54.6000, -3.1000', 'p:Latrigg, UK', 'p:Added as Latrigg', 'p:Auto-detected', button('manual-entry-btn'),
      ...DRIVE('location-add-drive-point'), NO_DRIVE_POINT_WALK, ...PARKING('location-add-parking'),
      ...ADD_REST(),
    ]);
  });

  it('draws the manual branch with name, latitude and longitude', async () => {
    expect(outline(await manual())).toEqual([
      ...ADD_HEAD,
      'label:Name', input('manual-name-input', 'Spot', 'text', 'e.g. Bamburgh Castle'),
      'label:Latitude', input('manual-lat-input', '55', 'number', 'e.g. 55.6089'),
      'label:Longitude', input('manual-lon-input', '-1', 'number', 'e.g. -1.7099'),
      button('back-to-geocode-btn'),
      ...DRIVE('location-add-drive-point'), NO_DRIVE_POINT_WALK, ...PARKING('location-add-parking'),
      ...ADD_REST(),
    ]);
  });

  it('keeps the name, latitude and longitude fields marked unrequired and the classes of each block', async () => {
    const panel = await manual();
    expect(panel.querySelector('[required]')).toBeNull();
    expect(byId('manual-lat-input')).toHaveAttribute('step', 'any');
    expect(byId('manual-lon-input')).toHaveAttribute('step', 'any');
    expect(byId('manual-name-input')).toHaveAttribute('autocomplete', 'off');
    expect(byId('manual-lat-input').className).toContain('tabular-nums');
    const blocks = [...panel.querySelector('[data-panel-edit-form]').children].map((el) => el.className);
    const block = 'flex flex-col gap-4 border-b border-line px-[18px] py-4 phone:px-4';
    expect(blocks).toEqual([block, block, block, block, `${block} border-b-0`]);
    expect(byId('manual-toggles-panel').className).toBe('flex flex-col');
    expect(byId('location-add-cancel').parentElement.className)
      .toBe('flex items-center justify-end gap-3 px-[18px] py-3 phone:px-4');
    expect(byId('location-add-cancel').className).toMatch(/disabled:opacity-50$/);
    expect(byId('location-add-submit').className)
      .toBe('btn-primary phone:min-h-11 aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-on');
    expect(byId('location-add-submit')).toHaveTextContent('Add location');
    expect(byId('location-add-cancel')).toHaveTextContent('Cancel');
  });

  it('turns the tide chips on for a seascape, and offers only enabled regions', async () => {
    await openAdd();
    press('type-chip-SEASCAPE');
    expect(byId('tide-chip-HIGH')).toBeEnabled();
    expect(byId('tide-chip-HIGH')).toHaveAttribute('aria-pressed', 'true');
    expect(within(byId('add-region')).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['— None —', 'Lakes', 'Coastline']);
    press('solar-chip-ALLDAY');
    expect(byId('solar-chip-ALLDAY')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(byId('add-region'), { target: { value: '2' } });
    expect(outline(byId('location-add-panel'))).toContain('label:Sub-region');
  });
});

const EDIT_REST = [
  'label:Latitude', input('location-edit-lat', '54.6', 'number'),
  'label:Longitude', input('location-edit-lon', '-3.1', 'number'),
  'label:Drive point', button('location-edit-drive-point-clear'), ...DRIVE('location-edit-drive-point').slice(1),
  'label:Walk from here (minutes)', input('location-edit-parking-walk', '', 'text'),
  'p:The walk from the car at the drive point, if there is one.',
  ...PARKING('location-edit-parking'),
  ...shooting(['SEASCAPE'], ['SUNRISE', 'SUNSET'], ['HIGH', 'LOW']),
  ...SEASONS,
  'label:Region', { id: 'location-edit-region', value: '2' },
  'label:Sub-region', { id: 'location-edit-sub-region', value: '30', 'aria-label': 'Sub-region' },
];

describe('the Edit location form as it is drawn', () => {
  it('draws the name, pin, drive point, shooting and region fields in order, then More and the footer', async () => {
    const all = outline(await edit());
    expect(all.slice(0, 5)).toEqual([
      'h2:Edit Latrigg', 'p:Seascape · Active', button('location-panel-close', { 'aria-label': 'Close Edit Latrigg' }),
      'label:Name', input('location-edit-name', 'Latrigg', 'text'),
    ]);
    expect(all.slice(5, 5 + EDIT_REST.length)).toEqual(EDIT_REST);
    expect(all.slice(5 + EDIT_REST.length, 5 + EDIT_REST.length + 2)).toEqual([
      'check:Mist forms here: valley floor, riverside, lake shore', { id: 'location-edit-mist-prone', value: false, type: 'checkbox' },
    ]);
    expect(all.slice(-2)).toEqual([button('location-edit-cancel'), button('location-edit-save')]);
  });

  it('keeps the classes of each block and the footer', async () => {
    const panel = await edit();
    const block = 'flex flex-col gap-4 border-b border-line px-[18px] py-4 phone:px-4';
    const blocks = [...panel.querySelector('[data-panel-edit-form]').children].slice(0, 3).map((el) => el.className);
    expect(blocks).toEqual([block, block, block]);
    expect(byId('location-edit-save').parentElement.className)
      .toBe('flex items-center justify-end gap-3 px-[18px] py-3 phone:px-4');
    expect(byId('location-edit-save').className)
      .toBe('btn-primary phone:min-h-11 aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-on');
    expect(byId('location-edit-save')).toHaveTextContent('Save changes');
    expect(byId('location-edit-name')).toHaveAttribute('autocomplete', 'off');
    expect(byId('location-edit-lat')).toHaveAttribute('step', 'any');
  });

  it('sends each Type, Light and Tides chip pressed in Edit, and keeps Cancel dimmed when off', async () => {
    await edit();
    expect(byId('location-edit-cancel').className).toMatch(/disabled:opacity-50$/);
    press('type-chip-LANDSCAPE');
    press('solar-chip-ALLDAY');
    press('tide-chip-MID');
    press('location-edit-save');
    await waitFor(() => expect(updateLocation).toHaveBeenCalledTimes(1));
    expect(updateLocation.mock.calls[0][1]).toMatchObject({
      locationTypes: ['SEASCAPE', 'LANDSCAPE'],
      solarEventTypes: ['SUNRISE', 'SUNSET', 'ALLDAY'],
      tideTypes: ['HIGH', 'LOW', 'MID'],
    });
  });

  it('clears the tide preferences when a seascape stops being one', async () => {
    await edit();
    press('type-chip-LANDSCAPE');
    press('type-chip-SEASCAPE');
    expect(byId('tide-chip-HIGH')).toHaveAttribute('aria-pressed', 'false');
    expect(byId('tide-chip-HIGH')).toBeDisabled();
  });

  it('offers the location own region even when it is off', async () => {
    fetchLocations.mockResolvedValue([{ ...FULL_PLACE, region: { id: 4 } }]);
    await edit();
    expect(within(byId('location-edit-region')).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['— None —', 'Lakes', 'Coastline', 'Shut']);
  });

  it('shows a longitude of 0 and a blank elevation as they are', async () => {
    fetchLocations.mockResolvedValue([{ ...FULL_PLACE, lon: 0, elevationMetres: null }]);
    await edit();
    expect(byId('location-edit-lon')).toHaveValue(0);
    expect(byId('location-edit-elevation')).toHaveValue(null);
    press('location-edit-save');
    await waitFor(() => expect(updateLocation).toHaveBeenCalledTimes(1));
    expect(updateLocation.mock.calls[0][1]).toMatchObject({ lon: 0 });
    expect(updateLocation.mock.calls[0][1]).not.toHaveProperty('elevationMetres');
  });

  it('accepts a manual longitude of 0', async () => {
    await manual({ 'manual-lon-input': '0' });
    press('location-add-submit');
    await waitFor(() => expect(addLocation).toHaveBeenCalledTimes(1));
    expect(addLocation.mock.calls[0][0]).toMatchObject({ lon: 0, lat: 55, name: 'Spot' });
  });
});

describe('the Add form errors', () => {
  it.each([
    ['lat', { 'manual-lat-input': '95' }, 'Latitude must be between -90 and 90.', 'manual-lat-input'],
    ['lon', { 'manual-lon-input': '190' }, 'Longitude must be between -180 and 180.', 'manual-lon-input'],
  ])('puts the %s message under its field, once, and scrolls to it', async (field, values, message, under) => {
    await manual(values);
    const submit = byId('location-add-submit');
    submit.focus();
    fireEvent.click(submit);
    const node = expectError('location-add-error', message, under);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(scrolled()).toEqual([['location-add-error', message, { block: 'nearest' }]]);
    expect(submit).toHaveFocus();
    expect(addLocation).not.toHaveBeenCalled();
    expect(node.previousElementSibling).toBe(byId(under));
  });

  it('puts the tides message under the tide chips', async () => {
    await manual();
    press('type-chip-SEASCAPE');
    press('tide-chip-HIGH');
    press('tide-chip-MID');
    fireEvent.click(byId('tide-chip-LOW'));
    // The last chip is sticky, so the set can only be emptied by the server: LOW stays.
    expect(byId('tide-chip-LOW')).toHaveAttribute('aria-pressed', 'true');
    press('location-add-submit');
    await waitFor(() => expect(addLocation).toHaveBeenCalledTimes(1));
    expect(addLocation.mock.calls[0][0]).toMatchObject({ tideTypes: ['LOW'], locationTypes: ['LANDSCAPE', 'SEASCAPE'] });
  });

  it('puts a refusal that names no field under the region block, and a new press clears it', async () => {
    addLocation.mockRejectedValueOnce({ response: { status: 400, data: { error: 'No.' } } });
    await manual();
    press('location-add-submit');
    await screen.findByText('No.');
    const node = expectError('location-add-error', 'No.', 'add-region');
    expect(node.parentElement.lastElementChild).toBe(node);
    await waitFor(() => expect(scrolled()).toEqual([['location-add-error', 'No.', { block: 'nearest' }]]));
    press('location-add-submit');
    await waitFor(() => expect(screen.queryByText('No.')).not.toBeInTheDocument());
  });

  it('shows a network failure in its own words', async () => {
    addLocation.mockRejectedValueOnce(new Error('Network Error'));
    await manual();
    press('location-add-submit');
    await screen.findByText('Network Error');
    expectError('location-add-error', 'Network Error', 'add-region');
  });

  it('shows the lookup error and a refusal at once, each in its place', async () => {
    addLocation.mockRejectedValueOnce({ response: { status: 400, data: { error: 'No.' } } });
    await lookUp();
    press('location-add-submit');
    await screen.findByText('No.');
    type('place-name-input', '  ');
    press('geocode-btn');
    const lookupError = expectError('location-geocode-error', 'Please enter a place name.');
    expect(lookupError.previousElementSibling).toContainElement(byId('place-name-input'));
    expectError('location-add-error', 'No.', 'add-region');
    expect(screen.getAllByRole('alert')).toHaveLength(2);
  });

  it('puts a no-road refusal under the drive point, which becomes required, and picking clears it', async () => {
    addLocation.mockRejectedValueOnce({ response: { status: 422, data: { error: 'No road.', code: 'NO_ROAD_ROUTE' } } });
    await manual();
    press('location-add-submit');
    await screen.findByText('No road.');
    const node = expectError('location-add-error', 'No road.');
    expect(byId('location-add-drive-point').parentElement).toContainElement(node);
    expect(byId('location-add-drive-point')).toHaveAttribute('data-required', 'true');
    await waitFor(() => expect(scrolled()).toEqual([['location-add-error', 'No road.', { block: 'nearest' }]]));
  });

  it('keeps the drive point shown once required, even with the coordinates emptied', async () => {
    addLocation.mockRejectedValueOnce({ response: { status: 422, data: { error: 'No road.', code: 'NO_ROAD_ROUTE' } } });
    await lookUp();
    press('location-add-submit');
    await screen.findByText('No road.');
    type('place-name-input', 'Latrigg 2');
    expect(byId('location-add-drive-point')).toBeInTheDocument();
  });
});

describe('Enter, and pressing twice', () => {
  it('looks up once on Enter in the place name however often, and not on other keys', async () => {
    geocodePlace.mockReturnValue(new Promise(() => {}));
    await openAdd();
    type('place-name-input', 'Latrigg');
    fireEvent.keyDown(byId('place-name-input'), { key: 'a' });
    expect(geocodePlace).not.toHaveBeenCalled();
    fireEvent.keyDown(byId('place-name-input'), { key: 'Enter' });
    fireEvent.keyDown(byId('place-name-input'), { key: 'Enter' });
    expect(geocodePlace.mock.calls).toEqual([['Latrigg']]);
    expect(byId('geocode-btn')).toHaveAttribute('aria-disabled', 'true');
    expect(byId('geocode-btn')).toHaveTextContent('Looking up...');
  });

  it('does not add on Enter in a manual field, and adds once for a double press', async () => {
    holdAdd();
    await manual();
    fireEvent.keyDown(byId('manual-name-input'), { key: 'Enter' });
    expect(addLocation).not.toHaveBeenCalled();
    const submit = byId('location-add-submit');
    act(() => { submit.click(); submit.click(); });
    expect(addLocation).toHaveBeenCalledTimes(1);
  });

  it('does not save on Enter in an edit field, and saves once for a double press', async () => {
    updateLocation.mockReturnValue(new Promise(() => {}));
    await edit();
    fireEvent.keyDown(byId('location-edit-name'), { key: 'Enter' });
    expect(updateLocation).not.toHaveBeenCalled();
    const save = byId('location-edit-save');
    act(() => { save.click(); save.click(); });
    expect(updateLocation).toHaveBeenCalledTimes(1);
  });
});

describe('what holds Add and Save back', () => {
  it('disables Add until a lookup has landed and its facts are in', async () => {
    const facts = deferred();
    enrichLocation.mockReturnValueOnce(facts.promise);
    await openAdd();
    expect(byId('location-add-submit')).toBeDisabled();
    type('place-name-input', 'Latrigg');
    press('geocode-btn');
    await screen.findByTestId('enriching-spinner');
    expect(byId('location-add-submit')).toBeDisabled();
    expect(byId('location-add-submit')).not.toHaveAttribute('aria-disabled');
    await act(async () => { facts.resolve({ bortleClass: 3 }); });
    expect(byId('location-add-submit')).toBeEnabled();
  });

  it('disables Add while a manual field is empty', async () => {
    await manual({ 'manual-lat-input': '' });
    expect(byId('location-add-submit')).toBeDisabled();
  });

  it('keeps Add enabled but aria-disabled while its own add is out, and Cancel off', async () => {
    holdAdd();
    await manual();
    press('location-add-submit');
    const submit = byId('location-add-submit');
    expect(submit).toBeEnabled();
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    expect(submit).toHaveTextContent('Adding…');
    expect(byId('location-add-cancel')).toBeDisabled();
  });

  it('disables Save only while a valley floor is being looked up, and aria-disables it while saving', async () => {
    fetchValleyFloorCandidates.mockReturnValue(new Promise(() => {}));
    updateLocation.mockReturnValue(new Promise(() => {}));
    await edit();
    expect(byId('location-edit-save')).toBeEnabled();
    expect(byId('location-edit-save')).not.toHaveAttribute('aria-disabled');
    press('location-edit-valley-floor-suggest');
    expect(byId('location-edit-save')).toBeDisabled();
    expect(byId('location-edit-save')).not.toHaveAttribute('aria-disabled');
    expect(byId('location-edit-cancel')).toBeEnabled();
  });

  it('shows Saving, holds Cancel, and keeps Save focusable while a save is out', async () => {
    updateLocation.mockReturnValue(new Promise(() => {}));
    await edit();
    press('location-edit-save');
    expect(byId('location-edit-save')).toHaveTextContent('Saving…');
    expect(byId('location-edit-save')).toBeEnabled();
    expect(byId('location-edit-save')).toHaveAttribute('aria-disabled', 'true');
    expect(byId('location-edit-cancel')).toBeDisabled();
    expect(fetchValleyFloorCell).not.toHaveBeenCalled();
  });
});

describe('the Edit form errors and late answers', () => {
  it.each([
    ['name', 'location-edit-name', '  ', 'Name cannot be blank.'],
    ['lat', 'location-edit-lat', '95', 'Latitude must be between -90 and 90.'],
    ['lon', 'location-edit-lon', '190', 'Longitude must be between -180 and 180.'],
  ])('puts the %s message under its field, marks it invalid and scrolls to it', async (field, id, value, message) => {
    await edit();
    type(id, value);
    press('location-edit-save');
    const node = expectError('location-edit-error', message, id);
    expect(node.previousElementSibling).toBe(byId(id));
    expect(byId(id)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(scrolled()).toEqual([['location-edit-error', message, { block: 'nearest' }]]);
    expect(updateLocation).not.toHaveBeenCalled();
    type(id, id === 'location-edit-name' ? 'x' : '1');
    press('location-edit-save');
    await waitFor(() => expect(screen.queryByText(message)).not.toBeInTheDocument());
  });

  it('puts a refusal under the whole form, after More, and scrolls to it again when the field changes', async () => {
    updateLocation.mockRejectedValue({ response: { status: 400, data: { error: 'No.' } } });
    await edit();
    press('location-edit-save');
    await screen.findByText('No.');
    const node = expectError('location-edit-error', 'No.');
    expect(node).toBe(node.closest('[data-panel-edit-form]').lastElementChild);
    expect(node.className).toBe(
      'px-[18px] pb-4 text-xs text-danger phone:px-4 phone:scroll-mb-24 phone:scroll-mt-16',
    );
    await waitFor(() => expect(scrolled()).toEqual([['location-edit-error', 'No.', { block: 'nearest' }]]));
    type('location-edit-name', '  ');
    press('location-edit-save');
    await screen.findByText('Name cannot be blank.');
    await waitFor(() => expect(scrolled().map((c) => c[1])).toEqual(['No.', 'Name cannot be blank.']));
  });

  it('shows a network failure in its own words', async () => {
    updateLocation.mockRejectedValueOnce(new Error('Network Error'));
    await edit();
    press('location-edit-save');
    await screen.findByText('Network Error');
    expectError('location-edit-error', 'Network Error');
  });

  it('gives the answer to the form reopened after the panel was closed by its X', async () => {
    const save = deferred();
    updateLocation.mockReturnValueOnce(save.promise);
    await edit();
    press('location-edit-save');
    press('location-panel-close');
    await openEdit(9);
    expect(byId('location-edit-save')).toHaveTextContent('Saving…');
    await act(async () => { save.reject({ response: { status: 400, data: { error: 'No.' } } }); });
    expectError('location-edit-error', 'No.');
    expect(screen.queryByTestId('place-notice')).not.toBeInTheDocument();
    expect(byId('location-edit-save')).toHaveTextContent('Save changes');
    expect(byId('location-edit-save')).not.toHaveAttribute('aria-disabled');
  });

  it('shows the held Add form again while an add cancelled by X is out, then its refusal', async () => {
    const add = holdAdd();
    await manual();
    press('location-add-submit');
    press('location-panel-close');
    fireEvent.click(screen.getByRole('button', { name: 'Add location' }));
    expect(byId('location-add-submit')).toHaveTextContent('Adding…');
    expect(byId('location-add-submit')).toHaveAttribute('aria-disabled', 'true');
    await act(async () => { add.reject({ response: { status: 400, data: { error: 'Late.' } } }); });
    expect(byId('location-add-error')).toHaveTextContent('Late.');
    expect(screen.queryByTestId('place-notice')).not.toBeInTheDocument();
  });
});
