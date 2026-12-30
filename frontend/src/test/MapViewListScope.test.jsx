/**
 * The places the Map hands the List (mapview-split-plan.md section 5, step M0): the scope segment, then the door's
 * named-spot lens and the dark-sky filter; and the places inside a picked-out warning. The drive tier does not narrow
 * this set: the List gates on reach itself, so a place with no drive time yet stays. No other suite pressed the List
 * with any of these on.
 *
 * <p>What breaks if these fail: the list names places the map is not showing, or cannot put a warning's places first.
 */
import { describe, it, expect } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import './mapViewMocks.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { TODAY, locations } from './mapViewGlanceFixtures.js';

const { door, renderMap } = installGlanceHooks();

const planDoor = (extra) => ({
  source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET', region: null, minRating: null, limitMinutes: null,
  locationName: null, ...extra,
});

/** Presses the List and returns what the shell was handed. */
const pressList = () => {
  fireEvent.click(screen.getByTestId('map-list-button'));
  return door.onOpenList.mock.calls.at(-1)[0];
};
const keysOf = (request) => [...request.spotKeys].sort();

describe('the places the Map hands the List', () => {
  it('are only the door\'s named spots while its lens stands', async () => {
    await renderMap({ planHandoff: planDoor({ focusNames: ['Tynemouth'] }) });
    expect(keysOf(pressList())).toEqual(['#2']);
  });

  it('are only the dark-sky places once that filter is on', async () => {
    await renderMap();
    fireEvent.click(screen.getByTestId('wf-filters-chip'));
    fireEvent.click(screen.getByTestId('dark-sky-filter-toggle'));
    // Bortle 4 and 2 are dark skies in the shared fixtures; Tynemouth (6) is not.
    expect(keysOf(pressList())).toEqual(['#1', '#3']);
  });

  it('keep a place whose drive is still pending under a drive tier, and name the tier', async () => {
    const reachById = new Map([
      [1, { driveMinutes: 30 }],
      [2, { driveMinutes: null, driveStatus: 'PENDING' }],
      [3, { driveMinutes: 80 }],
    ]);
    await renderMap({ reachById });
    fireEvent.click(screen.getByTestId('wf-filters-chip'));
    fireEvent.click(screen.getByTestId('drive-time-filter-45'));
    const request = pressList();
    // 80 minutes is over the tier but stays: the list's own control can loosen it. So does a drive not measured yet.
    expect(keysOf(request)).toEqual(['#1', '#2', '#3']);
    expect(request.tierId).toBe('45');
  });

  it('come with the ids inside the picked-out warning', async () => {
    await renderMap({ locations: locations(), planHandoff: planDoor({ warnFilter: { warningId: 'a', regionId: null } }) });
    expect([...pressList().warnIds]).toEqual([1]);
  });
});
