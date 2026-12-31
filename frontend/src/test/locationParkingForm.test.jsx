/**
 * The walk and other-places-to-park fields of both location forms, through LocationManagementView with the real hooks
 * (parking-spots-plan).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { answerWith, byId, press, type } from './formPinKit.js';
import { FULL_PLACE, openEdit } from './locationHookKit.js';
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

const { fetchLocations, updateLocation, addLocation } = forecastApi;

const SHORE = { name: 'Example Farm shore', lat: 54.61, lon: -3.14, whenToUse: 'At low water', walkMinutes: 5 };
const BAY = { name: 'Example Bay', lat: 54.62, lon: -3.15, whenToUse: null, walkMinutes: null };
const PLACE = { ...FULL_PLACE, drivePointWalkMinutes: 10, parkingSpots: [SHORE, BAY] };
const MAIN = { drivePointName: 'Keswick', drivePointLat: 54.6, drivePointLon: -3.13 };

beforeEach(() => {
  vi.clearAllMocks();
  window.location.hash = '';
  Element.prototype.scrollIntoView = vi.fn();
  answerWith(
    { ...areaApi, ...forecastApi, fetchRegions, fetchTideStats },
    {
      fetchTideStats: null,
      fetchRegions: [],
      fetchLocations: [PLACE],
      addLocation: { id: 99, name: 'Spot' },
      updateLocation: {},
      fetchAreas: [],
      fetchUncoveredLocations: [],
      fetchLocationAliases: {},
      setLocationAliases: [],
    },
  );
});

const view = () => render(<LocationManagementView onLocationsChanged={() => {}} />);

async function edit() {
  view();
  await openEdit(9);
  await screen.findByTestId('location-edit-parking-walk');
}

async function addManual() {
  view();
  fireEvent.click(await screen.findByRole('button', { name: 'Add location' }));
  press('manual-entry-btn');
  type('manual-name-input', 'Spot');
  type('manual-lat-input', '54.6');
  type('manual-lon-input', '-3.1');
}

const save = async () => {
  press('location-edit-save');
  await waitFor(() => expect(updateLocation).toHaveBeenCalledTimes(1));
  return updateLocation.mock.calls[0][1];
};

const button = (name) => screen.getByRole('button', { name });

const refusal = (status, data) => Object.assign(new Error('refused'), { response: { status, data } });

const PUBLIC_NOTE = 'Every reader is shown these names, notes and walks. The access note is admin only.';

describe('the Edit form parking fields', () => {
  it('says under Other places to park that every reader is shown them', async () => {
    await edit();

    expect(byId('location-edit-parking-public-note')).toHaveTextContent(PUBLIC_NOTE);
  });

  it('show the stored walk and spots, and send neither when untouched', async () => {
    await edit();

    expect(byId('location-edit-parking-walk')).toHaveValue('10');
    expect(byId('location-edit-parking-spot-0-name')).toHaveValue('Example Farm shore');
    expect(byId('location-edit-parking-spot-0-coords')).toHaveValue('54.61, -3.14');
    const payload = await save();
    expect(payload).not.toHaveProperty('parkingSpots');
    expect(payload).not.toHaveProperty('drivePointWalkMinutes');
    expect(payload).not.toHaveProperty('clearDrivePointWalk');
  });

  it('sends a walk change on its own', async () => {
    await edit();
    type('location-edit-parking-walk', '15');

    expect(await save()).toMatchObject({ drivePointWalkMinutes: 15 });
    expect(updateLocation.mock.calls[0][1]).not.toHaveProperty('parkingSpots');
  });

  it('reorders, removes and adds rows, sending the whole list', async () => {
    await edit();
    fireEvent.click(button('Move Example Bay up'));
    fireEvent.click(button('Remove Example Farm shore'));
    press('location-edit-parking-spot-add');
    type('location-edit-parking-spot-1-name', 'Example lay-by');
    type('location-edit-parking-spot-1-coords', '54.63, -3.16');

    expect((await save()).parkingSpots).toEqual([
      BAY, { name: 'Example lay-by', lat: 54.63, lon: -3.16, whenToUse: null, walkMinutes: null },
    ]);
  });

  it('sends an empty list when the last spot is removed, and puts focus on Add', async () => {
    await edit();
    button('Remove Example Bay').focus();
    fireEvent.click(button('Remove Example Bay'));
    button('Remove Example Farm shore').focus();
    fireEvent.click(button('Remove Example Farm shore'));

    expect(byId('location-edit-parking-spot-add')).toHaveFocus();
    expect((await save()).parkingSpots).toEqual([]);
  });

  it('stops at four spots', async () => {
    await edit();
    press('location-edit-parking-spot-add');
    press('location-edit-parking-spot-add');
    press('location-edit-parking-spot-add');

    expect(screen.queryByTestId('location-edit-parking-spot-4')).toBeNull();
    expect(byId('location-edit-parking-spot-add')).toHaveAttribute('aria-disabled', 'true');
  });

  it('swaps a spot with the main one in one save', async () => {
    await edit();
    fireEvent.click(button('Make Example Farm shore the main spot'));

    expect(await save()).toMatchObject({
      drivePointName: 'Example Farm shore',
      drivePointLat: 54.61,
      drivePointLon: -3.14,
      drivePointWalkMinutes: 5,
      parkingSpots: [
        { name: 'Keswick', lat: 54.6, lon: -3.13, whenToUse: null, walkMinutes: 10 }, BAY,
      ],
    });
  });

  it('keeps the walk through a paste at the same coordinates, and drops it for a new place', async () => {
    await edit();
    type('location-edit-drive-point-paste-name', 'Renamed');
    type('location-edit-drive-point-paste-coords', `${MAIN.drivePointLat}, ${MAIN.drivePointLon}`);
    press('location-edit-drive-point-paste-use');
    expect(byId('location-edit-parking-walk')).toHaveValue('10');

    type('location-edit-drive-point-paste-name', 'Elsewhere');
    type('location-edit-drive-point-paste-coords', '54.7, -3.2');
    press('location-edit-drive-point-paste-use');
    expect(byId('location-edit-parking-walk')).toHaveValue('');
    expect(await save()).toMatchObject({ drivePointName: 'Elsewhere', drivePointLat: 54.7 });
    expect(updateLocation.mock.calls[0][1]).not.toHaveProperty('drivePointWalkMinutes');
  });

  it('refuses unreadable pasted coordinates and a nameless point, changing nothing', async () => {
    await edit();
    type('location-edit-drive-point-paste-name', 'Elsewhere');
    type('location-edit-drive-point-paste-coords', 'here');
    press('location-edit-drive-point-paste-use');
    expect(byId('location-edit-drive-point-paste-error')).toHaveTextContent('Paste coordinates');

    type('location-edit-drive-point-paste-name', ' ');
    type('location-edit-drive-point-paste-coords', '54.7, -3.2');
    fireEvent.keyDown(byId('location-edit-drive-point-paste-coords'), { key: 'Enter' });
    expect(byId('location-edit-drive-point-paste-error')).toHaveTextContent('Give the drive point a name.');
    expect(byId('location-edit-parking-walk')).toHaveValue('10');
    expect(updateLocation).not.toHaveBeenCalled();
  });

  it('puts an unsendable row on its own row and sends nothing', async () => {
    await edit();
    type('location-edit-parking-spot-1-coords', 'nowhere');
    press('location-edit-save');

    const row = byId('location-edit-parking-spot-1');
    expect(row).toHaveTextContent('Paste coordinates such as');
    expect(byId('location-edit-parking-spot-0')).not.toHaveTextContent('Paste coordinates');
    expect(updateLocation).not.toHaveBeenCalled();
    type('location-edit-parking-spot-1-coords', '54.62, -3.15');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('puts an unsendable walk under the walk field', async () => {
    await edit();
    type('location-edit-parking-walk', '500');
    press('location-edit-save');

    expect(screen.getByRole('alert')).toHaveTextContent('from 0 to 180');
    expect(updateLocation).not.toHaveBeenCalled();
  });

  it.each([
    [400, { error: 'Spot is too far from the location.', field: 'parkingSpot', spotIndex: 1 }],
    [422, {
      error: 'No road route reaches the parking spot.', code: 'NO_ROAD_ROUTE', field: 'parkingSpot', spotIndex: 1,
    }],
  ])('puts a %s refusal about a spot on that row, not on the drive point', async (status, data) => {
    updateLocation.mockRejectedValue(refusal(status, data));
    await edit();
    type('location-edit-parking-walk', '15');
    press('location-edit-save');

    await waitFor(() => expect(byId('location-edit-parking-spot-1')).toHaveTextContent(data.error));
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.queryByTestId('location-edit-drive-point')).not.toHaveAttribute('data-required');
  });
});

describe('the Add form parking fields', () => {
  it('says the same there', async () => {
    await addManual();

    expect(byId('location-add-parking-public-note')).toHaveTextContent(PUBLIC_NOTE);
  });

  it('send the walk and spots with a new location', async () => {
    await addManual();
    type('location-add-drive-point-paste-name', 'Example village');
    type('location-add-drive-point-paste-coords', '54.6, -3.13');
    press('location-add-drive-point-paste-use');
    type('location-add-parking-walk', '7');
    press('location-add-parking-spot-add');
    type('location-add-parking-spot-0-name', 'Example Bay');
    type('location-add-parking-spot-0-coords', '54.62, -3.15');
    press('location-add-submit');

    await waitFor(() => expect(addLocation).toHaveBeenCalledTimes(1));
    expect(addLocation.mock.calls[0][0]).toMatchObject({
      drivePointName: 'Example village', drivePointWalkMinutes: 7, parkingSpots: [BAY],
    });
  });

  it('send neither when none is given', async () => {
    await addManual();
    press('location-add-submit');

    await waitFor(() => expect(addLocation).toHaveBeenCalledTimes(1));
    expect(addLocation.mock.calls[0][0]).not.toHaveProperty('parkingSpots');
    expect(addLocation.mock.calls[0][0]).not.toHaveProperty('drivePointWalkMinutes');
  });

  it('keep an unsendable row on its row and add nothing', async () => {
    await addManual();
    press('location-add-parking-spot-add');
    press('location-add-submit');

    expect(byId('location-add-parking-spot-0')).toHaveTextContent('Give this parking spot a name.');
    expect(addLocation).not.toHaveBeenCalled();
  });

  it('put a refusal about a spot on that row', async () => {
    addLocation.mockRejectedValue(refusal(422, {
      error: 'No road route reaches the parking spot.', code: 'NO_ROAD_ROUTE', field: 'parkingSpot', spotIndex: 0,
    }));
    await addManual();
    press('location-add-parking-spot-add');
    type('location-add-parking-spot-0-name', 'Example Bay');
    type('location-add-parking-spot-0-coords', '54.62, -3.15');
    press('location-add-submit');

    await waitFor(() => expect(byId('location-add-parking-spot-0')).toHaveTextContent('No road route reaches'));
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('can make a typed spot the main one', async () => {
    await addManual();
    press('location-add-parking-spot-add');
    type('location-add-parking-spot-0-name', 'Example Bay');
    type('location-add-parking-spot-0-coords', '54.62, -3.15');
    fireEvent.click(button('Make Example Bay the main spot'));

    expect(screen.queryByTestId('location-add-parking-spot-0')).toBeNull();
    press('location-add-submit');
    await waitFor(() => expect(addLocation).toHaveBeenCalledTimes(1));
    expect(addLocation.mock.calls[0][0]).toMatchObject({ drivePointName: 'Example Bay', drivePointLat: 54.62 });
    expect(fetchLocations).toHaveBeenCalled();
  });
});

describe('typed but never used coordinates', () => {
  const PENDING = 'Press Use to set this drive point, or clear these boxes.';

  it.each(['name', 'coords'])('stop an edit save at the drive point when only the %s box is filled', async (box) => {
    await edit();
    type(`location-edit-drive-point-paste-${box}`, '54.7, -3.2');
    press('location-edit-save');

    expect(byId('location-edit-error')).toHaveTextContent(PENDING);
    expect(byId('location-edit-drive-point-paste-name')).toHaveAttribute('aria-invalid', 'true');
    expect(updateLocation).not.toHaveBeenCalled();

    type(`location-edit-drive-point-paste-${box}`, '');
    expect(screen.queryByRole('alert')).toBeNull();
    await save();
  });

  it('stop an add, and once used the add goes', async () => {
    await addManual();
    type('location-add-drive-point-paste-name', 'Example village');
    type('location-add-drive-point-paste-coords', '54.6, -3.13');
    press('location-add-submit');

    expect(byId('location-add-error')).toHaveTextContent(PENDING);
    expect(addLocation).not.toHaveBeenCalled();
    press('location-add-drive-point-paste-use');
    expect(byId('location-add-drive-point-paste-name')).toHaveValue('');
    press('location-add-submit');
    await waitFor(() => expect(addLocation).toHaveBeenCalledTimes(1));
  });

  it('keep the boxes in view when the pin is emptied', async () => {
    await addManual();
    type('location-add-drive-point-paste-name', 'Example village');
    type('manual-lat-input', '');

    expect(byId('location-add-drive-point-paste-name')).toHaveValue('Example village');
  });

  it('clear their own refusal as the boxes are typed in', async () => {
    await edit();
    press('location-edit-drive-point-paste-use');
    expect(byId('location-edit-drive-point-paste-error')).toBeInTheDocument();
    expect(byId('location-edit-drive-point-paste-coords')).toHaveAttribute('aria-invalid', 'true');

    type('location-edit-drive-point-paste-coords', '54');

    expect(screen.queryByTestId('location-edit-drive-point-paste-error')).toBeNull();
    expect(byId('location-edit-drive-point-paste-coords')).not.toHaveAttribute('aria-invalid');
  });
});

describe('a hand edit of the pin in Add', () => {
  it.each([['manual-lat-input', '54.61'], ['manual-lon-input', '-3.11']])(
    'keeps the drive point and its walk (%s)', async (input, value) => {
      await addManual();
      type('location-add-drive-point-paste-name', 'Example village');
      type('location-add-drive-point-paste-coords', '54.6, -3.13');
      press('location-add-drive-point-paste-use');
      type('location-add-parking-walk', '7');

      type(input, value);

      expect(byId('location-add-drive-point-name')).toHaveTextContent('Example village');
      expect(byId('location-add-parking-walk')).toHaveValue('7');
    },
  );
});

describe('a drive point too far from the pin', () => {
  const FAR = 'The drive point must be within 25 km of the location';

  it.each(['location-edit-lat', 'location-edit-lon'])(
    'is said at the drive point, not required, and goes when %s changes', async (pin) => {
      updateLocation.mockRejectedValue(refusal(400, { error: FAR, field: 'drivePoint' }));
      await edit();
      type('location-edit-parking-walk', '15');
      press('location-edit-save');

      await waitFor(() => expect(byId('location-edit-error')).toHaveTextContent(FAR));
      expect(byId('location-edit-drive-point').closest('div').parentElement).toHaveTextContent(FAR);
      expect(byId('location-edit-drive-point')).not.toHaveAttribute('data-required');
      type(pin, '54.5');
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('goes when the drive point is cleared', async () => {
    updateLocation.mockRejectedValue(refusal(400, { error: FAR, field: 'drivePoint' }));
    await edit();
    type('location-edit-parking-walk', '15');
    press('location-edit-save');
    await waitFor(() => expect(byId('location-edit-error')).toHaveTextContent(FAR));

    press('location-edit-drive-point-clear');

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is said at the drive point in Add, and goes when the pin is typed', async () => {
    addLocation.mockRejectedValue(refusal(400, { error: FAR, field: 'drivePoint' }));
    await addManual();
    press('location-add-submit');
    await waitFor(() => expect(byId('location-add-error')).toHaveTextContent(FAR));
    expect(byId('location-add-drive-point')).not.toHaveAttribute('data-required');

    type('manual-lat-input', '54.7');

    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('a spot refusal and the pin', () => {
  const FAR = "Parking spot 'Example Bay' must be within 25 km of the location";
  const answer = refusal(400, { error: FAR, field: 'parkingSpot', spotIndex: 1 });

  it('goes when the pin is corrected in Edit', async () => {
    updateLocation.mockRejectedValue(answer);
    await edit();
    type('location-edit-parking-walk', '15');
    press('location-edit-save');
    await waitFor(() => expect(byId('location-edit-parking-spot-1')).toHaveTextContent(FAR));

    type('location-edit-lat', '54.5');

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('goes when the pin is corrected in Add', async () => {
    addLocation.mockRejectedValue(refusal(400, { error: FAR, field: 'parkingSpot', spotIndex: 0 }));
    await addManual();
    press('location-add-parking-spot-add');
    type('location-add-parking-spot-0-name', 'Example Bay');
    type('location-add-parking-spot-0-coords', '54.62, -3.15');
    press('location-add-submit');
    await waitFor(() => expect(byId('location-add-parking-spot-0')).toHaveTextContent(FAR));

    type('manual-lon-input', '-3.14');

    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('spot rows for keyboard and screen reader users', () => {
  it('put focus on the new row Name, in both forms', async () => {
    await edit();
    press('location-edit-parking-spot-add');

    expect(byId('location-edit-parking-spot-2-name')).toHaveFocus();
  });

  it('name each row as a group', async () => {
    await edit();

    expect(screen.getByRole('group', { name: 'Parking spot 1' })).toContainElement(byId('location-edit-parking-spot-0-name'));
    expect(screen.getByRole('group', { name: 'Parking spot 2' })).toContainElement(byId('location-edit-parking-spot-1-name'));
  });

  it.each([
    ['name', ' ', 'Give this parking spot a name.'],
    ['coords', 'nowhere', 'Paste coordinates such as 55.1234, -1.5678.'],
    ['walk', '999', 'The walk must be a whole number of minutes from 0 to 180.'],
  ])('mark the %s field in error and describe it with the message', async (field, value, message) => {
    await edit();
    type(`location-edit-parking-spot-1-${field}`, value);
    press('location-edit-save');

    const input = byId(`location-edit-parking-spot-1-${field}`);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(message);
    expect(byId('location-edit-parking-spot-0-name')).not.toHaveAttribute('aria-invalid');
  });

  it('mark the walk from the drive point too', async () => {
    await edit();
    type('location-edit-parking-walk', '999');
    press('location-edit-save');

    expect(byId('location-edit-parking-walk')).toHaveAttribute('aria-invalid', 'true');
    expect(byId('location-edit-parking-walk')).toHaveAccessibleDescription(
      'The walk must be a whole number of minutes from 0 to 180.',
    );
  });

  it('give the row buttons a 44px minimum width on a phone', async () => {
    await edit();

    expect(byId('location-edit-parking-spot-0-up').className).toContain('phone:min-w-11');
  });
});
