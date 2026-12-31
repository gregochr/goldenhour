/**
 * The access note in Operations (access-notes-plan A1): the location panel's Getting there section, through the whole
 * view. Every place and note here is invented.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import LocationManagementView from '../components/LocationManagementView.jsx';
import { forgetPlaceWrites } from '../utils/placeWrites.js';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { deferred } from './locationHookKit.js';

vi.mock('../api/forecastApi', async () => (await import('./locationManagementMocks.js')).forecastApiMock());
vi.mock('../api/regionApi', async () => (await import('./locationManagementMocks.js')).regionApiMock());
vi.mock('../api/areaApi', async () => (await import('./locationManagementMocks.js')).areaApiMock());
vi.mock('../api/tideApi', async () => (await import('./locationManagementMocks.js')).tideApiMock());
vi.mock('../api/driveTimesAdminApi', async () => (await import('./locationManagementMocks.js')).driveTimesAdminApiMock());
vi.mock('../api/locationNotesApi', async () => (await import('./locationManagementMocks.js')).locationNotesApiMock());
vi.mock('../api/seasons', async () => (await import('./locationManagementMocks.js')).seasonsApiMock());
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn(() => false) }));

import { fetchLocations, setLocationEnabled } from '../api/forecastApi';
import { fetchRegions } from '../api/regionApi';
import { fetchAreas, fetchUncoveredLocations, fetchLocationAliases } from '../api/areaApi';
import { fetchLocationNote, saveLocationNote, removeLocationNote } from '../api/locationNotesApi';

const FARM = {
  id: 1, name: 'Example Farm', lat: 55.0, lon: -1.5, enabled: true, solarEventType: ['SUNRISE'],
  locationType: ['LANDSCAPE'], tideType: [], region: { id: 2, name: 'Lakes' }, drivePointName: 'Example village',
};
const OTHER = { ...FARM, id: 2, name: 'Example Point', drivePointName: null };

const NOTE = {
  locationId: 1,
  beforeText: 'The gate to the shore is locked overnight.',
  parkingText: 'Park at Example Farm.',
  otherHoursText: 'Leave the car in Example village.',
  tideText: 'High water suits the old fence.',
  source: 'A visit',
  checkedOn: null,
  statusLine: 'Not checked by PhotoCast yet',
};
const REFUSAL = { response: { status: 400, data: { error: 'Parking must be 600 characters or fewer' } } };
const TIMEOUT = { code: 'ECONNABORTED' };

const byId = (id) => screen.getByTestId(id);
const maybe = (id) => screen.queryByTestId(id);
const press = (id) => fireEvent.click(byId(id));
const type = (field, value) => fireEvent.change(byId(`location-note-input-${field}`), { target: { value } });
const escape = (target = document.body) => fireEvent.keyDown(target, { key: 'Escape' });
const notices = () => screen.queryAllByTestId('place-notice').map((node) => node.textContent);
const settle = async (held, how, value) => {
  await act(async () => { held[how](value); await held.promise.catch(() => {}); });
};

beforeEach(() => {
  vi.clearAllMocks();
  forgetPlaceWrites();
  window.location.hash = '';
  useIsMobile.mockReturnValue(false);
  fetchLocations.mockResolvedValue([FARM, OTHER]);
  fetchRegions.mockResolvedValue([{ id: 2, name: 'Lakes', enabled: true }]);
  fetchAreas.mockResolvedValue([]);
  fetchUncoveredLocations.mockResolvedValue([]);
  fetchLocationAliases.mockResolvedValue({});
  fetchLocationNote.mockResolvedValue(NOTE);
  saveLocationNote.mockReset();
  removeLocationNote.mockReset();
});

afterEach(() => vi.useRealTimers());

async function open(id = 1) {
  render(<LocationManagementView onLocationsChanged={() => {}} />);
  fireEvent.click(await screen.findByTestId(`locations-row-${id}`));
  return screen.findByTestId('location-note');
}

/** Opens the panel and its note form. */
async function openForm(id = 1) {
  await open(id);
  fireEvent.click(await screen.findByTestId('location-note-open'));
}

describe('the Getting there section', () => {
  it('draws the filled sections in order with the status line and the private source', async () => {
    const section = await open();

    await within(section).findByTestId('location-note-view');
    expect(within(byId('location-note-view')).getAllByText(
      /^(Before you set off|Parking|Outside those hours|Tide)$/,
    ).map((node) => node.textContent)).toEqual(['Before you set off', 'Parking', 'Outside those hours', 'Tide']);
    expect(byId('location-note-parkingText')).toHaveTextContent('Park at Example Farm.');
    expect(byId('location-note-status')).toHaveTextContent('Not checked by PhotoCast yet');
    expect(byId('location-note-source')).toHaveTextContent('Where this came from: A visit');
    expect(byId('location-note-open')).toHaveTextContent('Edit');
    expect(fetchLocationNote).toHaveBeenCalledWith(1);
  });

  it('leaves out an empty section and the source when there is none', async () => {
    fetchLocationNote.mockResolvedValue({ ...NOTE, beforeText: null, tideText: null, source: null });
    await open();

    await screen.findByTestId('location-note-view');
    expect(maybe('location-note-beforeText')).not.toBeInTheDocument();
    expect(maybe('location-note-tideText')).not.toBeInTheDocument();
    expect(maybe('location-note-source')).not.toBeInTheDocument();
    expect(byId('location-note-otherHoursText')).toBeInTheDocument();
  });

  it('says there is no note yet, offering Add', async () => {
    fetchLocationNote.mockResolvedValue(null);
    await open();

    expect(await screen.findByTestId('location-note-none')).toHaveTextContent('No access note yet');
    expect(byId('location-note-open')).toHaveTextContent('Add');
  });

  it('sits among the panel\'s own sections, so it keeps its divider', async () => {
    const section = await open();

    expect(section.nextElementSibling).toBe(byId('location-sky'));
    expect(section.previousElementSibling).toBe(byId('location-place'));
  });

  it('offers Try again after a failed load, and never an empty form or "no note"', async () => {
    fetchLocationNote.mockRejectedValueOnce(new Error('boom'));
    await open();

    expect(await screen.findByTestId('location-note-error')).toHaveTextContent("Couldn't load the access note.");
    expect(maybe('location-note-open')).not.toBeInTheDocument();
    expect(maybe('location-note-none')).not.toBeInTheDocument();

    press('location-note-retry');
    expect(await screen.findByTestId('location-note-view')).toBeInTheDocument();
  });

  it('drops a late reply after the reader has moved to another location', async () => {
    const slow = deferred();
    fetchLocationNote.mockImplementation((id) => (id === 1 ? slow.promise : Promise.resolve(null)));
    await open(1);
    press('locations-row-2');
    await screen.findByTestId('location-note-none');

    await settle(slow, 'resolve', NOTE);

    expect(byId('location-note-none')).toBeInTheDocument();
    expect(maybe('location-note-view')).not.toBeInTheDocument();
  });
});

describe('writing a note', () => {
  it('adds one: the form opens empty on its first field, sends every field, and focus returns to Edit', async () => {
    fetchLocationNote.mockResolvedValue(null);
    saveLocationNote.mockResolvedValue({ ...NOTE, parkingText: 'Park at Example Farm.' });
    await openForm();

    expect(byId('location-note-input-beforeText')).toHaveFocus();
    expect(byId('location-note-input-parkingText')).toHaveValue('');
    expect(maybe('location-note-remove')).not.toBeInTheDocument();
    type('parkingText', 'Park at Example Farm.');
    press('location-note-save');

    await screen.findByTestId('location-note-view');
    expect(saveLocationNote).toHaveBeenCalledWith(1, {
      beforeText: '', parkingText: 'Park at Example Farm.', otherHoursText: '', tideText: '', source: '', checkedOn: null,
    });
    expect(byId('location-note-open')).toHaveTextContent('Edit');
    await waitFor(() => expect(byId('location-note-open')).toHaveFocus());
    // The writer keeps the server's answer rather than asking again.
    expect(fetchLocationNote).toHaveBeenCalledTimes(1);
  });

  it('edits one, keeping the date with the text and capping the date at the real today', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2027-03-20T12:00:00Z'));
    fetchLocationNote.mockResolvedValue({ ...NOTE, checkedOn: '2027-03-14' });
    saveLocationNote.mockResolvedValue({ ...NOTE, tideText: 'Low water.' });
    await openForm();

    expect(byId('location-note-input-checked-on')).toHaveValue('2027-03-14');
    expect(byId('location-note-input-checked-on')).toHaveAttribute('max', '2027-03-20');
    type('tideText', 'Low water.');
    type('source', 'A second visit');
    type('checked-on', '2027-03-18');
    press('location-note-save');

    await waitFor(() => expect(saveLocationNote).toHaveBeenCalledWith(1, expect.objectContaining({
      tideText: 'Low water.', source: 'A second visit', checkedOn: '2027-03-18',
    })));
  });

  it('Cancel drops what was typed, sends nothing and returns focus to Edit', async () => {
    await openForm();
    type('parkingText', 'Something else');
    press('location-note-cancel');

    expect(maybe('location-note-form')).not.toBeInTheDocument();
    expect(saveLocationNote).not.toHaveBeenCalled();
    await waitFor(() => expect(byId('location-note-open')).toHaveFocus());
    press('location-note-open');
    expect(byId('location-note-input-parkingText')).toHaveValue('Park at Example Farm.');
  });

  it('removes through a confirmation, landing on Add', async () => {
    removeLocationNote.mockResolvedValue(undefined);
    await openForm();
    press('location-note-remove');
    expect(byId('confirm-dialog')).toHaveTextContent('The access note for Example Farm will be removed.');
    expect(removeLocationNote).not.toHaveBeenCalled();
    press('confirm-dialog-confirm');

    await screen.findByTestId('location-note-none');
    expect(removeLocationNote).toHaveBeenCalledWith(1);
    expect(byId('location-note-open')).toHaveTextContent('Add');
    await waitFor(() => expect(byId('location-note-open')).toHaveFocus());
  });

  it('cancelling the confirmation keeps the note and the form', async () => {
    await openForm();
    press('location-note-remove');
    press('confirm-dialog-cancel');

    expect(maybe('confirm-dialog')).not.toBeInTheDocument();
    expect(byId('location-note-form')).toBeInTheDocument();
    expect(removeLocationNote).not.toHaveBeenCalled();
  });

  it('holds the form while a save is out: read-only, one send, and Escape does nothing', async () => {
    const held = deferred();
    saveLocationNote.mockReturnValue(held.promise);
    await openForm();
    press('location-note-save');
    press('location-note-save');

    expect(saveLocationNote).toHaveBeenCalledTimes(1);
    expect(byId('location-note-save')).toHaveAttribute('aria-disabled', 'true');
    expect(byId('location-note-save')).toHaveTextContent('Saving…');
    expect(byId('location-note-input-parkingText')).toHaveAttribute('readonly');
    expect(byId('location-note-input-checked-on')).toHaveAttribute('readonly');
    press('location-note-cancel');
    press('location-note-remove');
    expect(maybe('confirm-dialog')).not.toBeInTheDocument();
    escape();
    escape(byId('location-note-input-tideText'));
    expect(byId('location-note-form')).toBeInTheDocument();

    await settle(held, 'resolve', NOTE);
    await waitFor(() => expect(maybe('location-note-form')).not.toBeInTheDocument());
  });

  it('shows the server\'s sentence under the form and keeps what was typed', async () => {
    saveLocationNote.mockRejectedValue(REFUSAL);
    await openForm();
    type('parkingText', 'Long words');
    press('location-note-save');

    expect(await screen.findByTestId('location-note-form-error'))
      .toHaveTextContent('Parking must be 600 characters or fewer');
    expect(byId('location-note-input-parkingText')).toHaveValue('Long words');
    expect(byId('location-note-save')).not.toHaveAttribute('aria-disabled');
    expect(notices()).toEqual([]);
  });

  it('says a save with no answer may have gone through', async () => {
    saveLocationNote.mockRejectedValue(TIMEOUT);
    await openForm();
    press('location-note-save');

    expect(await screen.findByTestId('location-note-form-error')).toHaveTextContent('may have been saved');
  });

  it('shows a refused removal under the form', async () => {
    removeLocationNote.mockRejectedValue({ response: { status: 500, data: {} } });
    await openForm();
    press('location-note-remove');
    press('confirm-dialog-confirm');

    expect(await screen.findByTestId('location-note-form-error')).toHaveTextContent("Couldn't remove the access note.");
    expect(byId('location-note-form')).toBeInTheDocument();
  });

  it.each([
    ['refused', REFUSAL, 'The access note for Example Farm was not saved: Parking must be 600 characters or fewer'],
    ['unanswered', TIMEOUT, 'Example Farm: No answer came back, so its access note may have been saved. '
      + 'Reload the page, then check it.'],
  ])('a %s save that lands after the reader moved on is said in the list, naming the place', async (_, error, words) => {
    const held = deferred();
    saveLocationNote.mockReturnValue(held.promise);
    await openForm();
    press('location-note-save');
    press('locations-row-2');

    await settle(held, 'reject', error);

    await waitFor(() => expect(notices()).toEqual([words]));
  });

  it('says nothing about a good save that lands after the reader moved on', async () => {
    const held = deferred();
    saveLocationNote.mockReturnValue(held.promise);
    await openForm();
    press('location-note-save');
    press('locations-row-2');

    await settle(held, 'resolve', NOTE);

    expect(notices()).toEqual([]);
    expect(byId('location-panel-title')).toHaveTextContent('Example Point');
  });

  it('says a late failed removal in the list too', async () => {
    const held = deferred();
    removeLocationNote.mockReturnValue(held.promise);
    await openForm();
    press('location-note-remove');
    press('confirm-dialog-confirm');
    press('location-panel-close');
    // Straight after a dialog closes, the panel's close waits for the history to settle.
    await waitFor(() => expect(maybe('location-view-panel')).not.toBeInTheDocument());

    await settle(held, 'reject', REFUSAL);

    await waitFor(() => expect(notices())
      .toEqual(['The access note for Example Farm was not removed: Parking must be 600 characters or fewer']));
  });
});

/**
 * A server holding one note: reads answer with what is stored, and the first save is stored when the test releases it.
 */
function serverWithHeldSave() {
  let stored = NOTE;
  const held = deferred();
  const store = (body) => { stored = { ...stored, ...body }; return stored; };
  fetchLocationNote.mockImplementation((id) => Promise.resolve(id === 1 ? stored : null));
  saveLocationNote.mockImplementation((id, body) => Promise.resolve(store(body)));
  saveLocationNote.mockImplementationOnce((id, body) => held.promise.then(() => store(body)));
  return held;
}

describe('a write still out when the form is asked for again', () => {
  it.each([
    ['the phone\'s back bar', true, () => press('location-back')],
    ['another row and back', false, () => { press('locations-row-2'); press('locations-row-1'); }],
  ])('left by %s: no Edit until the save has landed, and the next save keeps it', async (_, phone, leave) => {
    useIsMobile.mockReturnValue(phone);
    const held = serverWithHeldSave();
    await openForm();
    type('parkingText', 'First save');
    press('location-note-save');
    leave();

    expect(await screen.findByTestId('location-note-writing')).toHaveTextContent('Saving the access note…');
    expect(maybe('location-note-open')).not.toBeInTheDocument();
    expect(maybe('location-note-view')).not.toBeInTheDocument();

    await settle(held, 'resolve');
    fireEvent.click(await screen.findByTestId('location-note-open'));
    expect(byId('location-note-input-parkingText')).toHaveValue('First save');
    type('tideText', 'Second save');
    press('location-note-save');

    await waitFor(() => expect(maybe('location-note-form')).not.toBeInTheDocument());
    expect(saveLocationNote).toHaveBeenCalledTimes(2);
    expect(saveLocationNote.mock.calls[1][1]).toEqual(expect.objectContaining({
      parkingText: 'First save', tideText: 'Second save',
    }));
  });

  it('says a removal is out, then offers Add', async () => {
    const held = deferred();
    removeLocationNote.mockReturnValue(held.promise);
    await openForm();
    press('location-note-remove');
    press('confirm-dialog-confirm');
    press('locations-row-2');
    // Straight after a dialog closes, the row's press waits for the history to settle.
    await waitFor(() => expect(byId('location-panel-title')).toHaveTextContent('Example Point'));
    press('locations-row-1');

    expect(await screen.findByTestId('location-note-writing')).toHaveTextContent('Removing the access note…');
    expect(maybe('location-note-open')).not.toBeInTheDocument();

    fetchLocationNote.mockResolvedValue(null);
    await settle(held, 'resolve');
    await waitFor(() => expect(byId('location-note-open')).toHaveTextContent('Add'));
  });

  it('shows the failed state, never the old note with Edit, when the read after it fails', async () => {
    const held = serverWithHeldSave();
    await openForm();
    press('location-note-save');
    press('locations-row-2');
    press('locations-row-1');
    await screen.findByTestId('location-note-writing');
    fetchLocationNote.mockRejectedValue(new Error('down'));

    await settle(held, 'resolve');

    expect(await screen.findByTestId('location-note-error')).toBeInTheDocument();
    expect(maybe('location-note-open')).not.toBeInTheDocument();
    expect(maybe('location-note-view')).not.toBeInTheDocument();
  });

  it('offers Edit at once after a refused one, without reading again', async () => {
    const held = deferred();
    saveLocationNote.mockReturnValue(held.promise);
    await openForm();
    press('location-note-save');
    press('locations-row-2');
    press('locations-row-1');
    await screen.findByTestId('location-note-writing');
    await waitFor(() => expect(fetchLocationNote).toHaveBeenCalledTimes(3));

    await settle(held, 'reject', REFUSAL);

    expect(await screen.findByTestId('location-note-open')).toHaveTextContent('Edit');
    expect(fetchLocationNote).toHaveBeenCalledTimes(3);
  });
});

describe('a write with no answer', () => {
  it('reads again, keeps the open draft and its error, and Cancel shows what the server holds', async () => {
    saveLocationNote.mockRejectedValue(TIMEOUT);
    await openForm();
    type('parkingText', 'My draft');
    fetchLocationNote.mockResolvedValue({ ...NOTE, parkingText: 'It was saved after all' });
    press('location-note-save');

    await screen.findByTestId('location-note-form-error');
    await waitFor(() => expect(fetchLocationNote).toHaveBeenCalledTimes(2));
    expect(byId('location-note-input-parkingText')).toHaveValue('My draft');
    expect(byId('location-note-form-error')).toHaveTextContent('may have been saved');
    expect(byId('location-note-remove')).toBeInTheDocument();

    press('location-note-cancel');

    expect(await screen.findByTestId('location-note-parkingText')).toHaveTextContent('It was saved after all');
    await waitFor(() => expect(byId('location-note-open')).toHaveFocus());
  });

  it('keeps the open form as it was when the read after it fails', async () => {
    removeLocationNote.mockRejectedValue(TIMEOUT);
    await openForm();
    type('parkingText', 'My draft');
    fetchLocationNote.mockRejectedValue(new Error('down'));
    press('location-note-remove');
    press('confirm-dialog-confirm');

    await screen.findByTestId('location-note-form-error');
    await waitFor(() => expect(fetchLocationNote).toHaveBeenCalledTimes(2));
    expect(byId('location-note-input-parkingText')).toHaveValue('My draft');
    expect(byId('location-note-remove')).toBeInTheDocument();
  });
});

describe('leaving the form', () => {
  it('hides the location Edit buttons while the note form is open', async () => {
    await open();
    await screen.findByTestId('location-note-open');
    expect(byId('edit-location-1')).toBeInTheDocument();
    expect(byId('location-drive-to-edit')).toBeInTheDocument();

    press('location-note-open');

    expect(maybe('edit-location-1')).not.toBeInTheDocument();
    expect(maybe('location-drive-to-edit')).not.toBeInTheDocument();
    expect(byId('location-drive-to-name')).toHaveTextContent('Example village');
  });

  it.each([
    ['a textarea', () => byId('location-note-input-parkingText')],
    ['a button', () => byId('location-note-cancel')],
    ['the page body', () => document.body],
  ])('Escape from %s cancels the edit first and closes the panel second', async (_, target) => {
    await openForm();

    escape(target());

    expect(maybe('location-note-form')).not.toBeInTheDocument();
    expect(byId('location-note')).toBeInTheDocument();
    await waitFor(() => expect(byId('location-note-open')).toHaveFocus());

    escape();
    await waitFor(() => expect(maybe('location-view-panel')).not.toBeInTheDocument());
  });

  it('Escape leaves focus where the reader has moved it', async () => {
    await openForm();
    byId('toggle-enabled-1').focus();

    escape(byId('toggle-enabled-1'));

    expect(maybe('location-note-form')).not.toBeInTheDocument();
    expect(byId('toggle-enabled-1')).toHaveFocus();
  });

  it('the phone\'s back bar cancels the edit first and closes the panel second', async () => {
    useIsMobile.mockReturnValue(true);
    await openForm();
    expect(byId('location-back')).toHaveAccessibleName('Back to Example Farm');

    press('location-back');
    expect(maybe('location-note-form')).not.toBeInTheDocument();
    expect(byId('location-back')).toHaveAccessibleName('Back to Locations');

    press('location-back');
    await waitFor(() => expect(maybe('location-view-panel')).not.toBeInTheDocument());
  });

  it('another row discards the draft', async () => {
    await openForm();
    type('parkingText', 'Half written');
    press('locations-row-2');
    press('locations-row-1');
    await screen.findByTestId('location-note-view');

    expect(maybe('location-note-form')).not.toBeInTheDocument();
    press('location-note-open');
    expect(byId('location-note-input-parkingText')).toHaveValue('Park at Example Farm.');
  });

  it('keeps the draft when the location is turned off mid-edit', async () => {
    setLocationEnabled.mockResolvedValue({ ...FARM, enabled: false });
    await openForm();
    type('parkingText', 'Half written');
    fetchLocations.mockResolvedValue([{ ...FARM, enabled: false }, OTHER]);

    press('toggle-enabled-1');
    await waitFor(() => expect(byId('toggle-enabled-1')).toHaveTextContent('Turn on'));

    expect(byId('location-note-input-parkingText')).toHaveValue('Half written');
  });
});
