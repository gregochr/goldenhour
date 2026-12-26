/**
 * "Getting there" on the place card (access-notes-plan A2): an ADMIN's access note, in both parents. Pro and Lite ask
 * nothing and draw nothing; the source is never drawn; one read serves the card while its place and the note version
 * stand. Every note here is the plan's invented example (D2).
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, renderHook, screen,
} from '@testing-library/react';

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../api/warningsApi.js', () => ({ getWarnings: vi.fn(() => Promise.resolve({ enabled: false, warnings: [] })) }));
vi.mock('../api/outcomeRatingApi.js', () => ({
  fetchMyRatings: vi.fn(),
  putRating: vi.fn(),
  fetchAllRatingsForSlot: vi.fn(),
}));
vi.mock('../api/locationNotesApi', async () => (await import('./locationManagementMocks.js')).locationNotesApiMock());

import { declared } from './cssRuleKit.js';
import MapPlacePanel from '../components/map/MapPlacePanel.jsx';
import MapCallout from '../components/map/MapCallout.jsx';
import useLocationNote from '../hooks/useLocationNote.js';
import { fetchLocationNote, saveLocationNote } from '../api/locationNotesApi';
import { LOCATION, OTHER, SUNSET_EVENT, TODAY, makeMap } from './placePanelKit.jsx';

const NOTE = {
  beforeText: 'The gate to the shore is locked overnight and usually opens at around 8:30am, so you\'ll need another '
    + 'way in for most sunrises.',
  parkingText: 'In the daytime, park at Example Farm. There\'s a small charge, so bring some coins.',
  otherHoursText: 'Leave the car in Example village and follow the coast path. Allow around 20 minutes, and take a torch.',
  tideText: 'High water suits the old fence running into the sea.',
  source: 'Private source line',
  checkedOn: null,
  statusLine: 'Not checked by PhotoCast yet',
};

const PAST = {
  ...SUNSET_EVENT, id: 'solar:2026-06-14:SUNSET', date: '2026-06-14', past: true, label: 'Yesterday sunset',
};
const HIGH_WATER = {
  id: `hw:${TODAY}:HIGH_WATER`, kind: 'hw', eventType: 'HIGH_WATER', date: TODAY, label: 'Tonight high water',
  dayLabel: 'Tonight', time: '12:40', badges: [],
};
const NIGHT = (kind) => ({
  id: `${kind}:${TODAY}`, kind, eventType: kind.toUpperCase(), date: TODAY, label: 'Tonight', time: '23:00', badges: [],
});
const HIDE = { ...LOCATION, id: 9, name: 'Example Hide', locationType: ['WILDLIFE'], tideType: [] };

const panel = (props = {}) => (
  <MapPlacePanel location={LOCATION} event={SUNSET_EVENT} rating={4} ratingKnown scoresKnown userRole="ADMIN" {...props} />
);
const callout = (props = {}) => (
  <MapCallout location={LOCATION} event={SUNSET_EVENT} rating={4} ratingKnown scoresKnown userRole="ADMIN" {...props} />
);

async function mount(element) {
  let result;
  await act(async () => { result = render(element); });
  return result;
}
const block = () => screen.queryByTestId('map-callout-access');
const press = async (testId) => { await act(async () => { fireEvent.click(screen.getByTestId(testId)); }); };

beforeEach(() => {
  currentMap = makeMap();
  fetchLocationNote.mockReset();
  fetchLocationNote.mockResolvedValue(NOTE);
});
afterEach(() => {
  currentMap = null;
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

describe('who sees it', () => {
  it('an ADMIN gets the four sections and the served status line, at the top of the write-up', async () => {
    await mount(panel());
    expect(screen.getByRole('heading', { name: 'Getting there' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Getting there' })).toBe(block());
    expect(screen.getByTestId('map-callout-access-beforeText')).toHaveTextContent(`Before you set off${NOTE.beforeText}`);
    expect(screen.getByTestId('map-callout-access-parkingText')).toHaveTextContent(`Parking${NOTE.parkingText}`);
    expect(screen.getByTestId('map-callout-access-otherHoursText'))
      .toHaveTextContent(`Outside those hours${NOTE.otherHoursText}`);
    expect(screen.getByTestId('map-callout-access-tideText')).toHaveTextContent(`Tide${NOTE.tideText}`);
    expect(screen.getByTestId('map-callout-access-status').textContent).toBe('Not checked by PhotoCast yet');
    expect(fetchLocationNote).toHaveBeenCalledTimes(1);
    expect(fetchLocationNote).toHaveBeenCalledWith(7);
  });

  it('never draws the source, in the panel or the expanded sheet', async () => {
    for (const element of [panel(), callout()]) {
      const view = await mount(element);
      if (screen.queryByTestId('map-sheet-more')) await press('map-sheet-more');
      expect(block()).toBeInTheDocument();
      expect(screen.getByTestId('map-callout')).not.toHaveTextContent('Private source line');
      view.unmount();
    }
  });

  it('an ADMIN who becomes PRO and back draws nothing as PRO, asks no more, and then shows it again', async () => {
    const view = await mount(panel());
    await act(async () => { view.rerender(panel({ userRole: 'PRO_USER' })); });
    expect(block()).toBeNull();
    expect(screen.queryByTestId('map-callout-access-slot')).toBeNull();
    await act(async () => { view.rerender(panel()); });
    expect(block()).toBeInTheDocument();
    expect(fetchLocationNote).toHaveBeenCalledTimes(1);
  });

  it('draws only the sections that are filled', async () => {
    fetchLocationNote.mockResolvedValue({ ...NOTE, beforeText: null, tideText: '' });
    await mount(panel());
    expect(screen.queryByTestId('map-callout-access-beforeText')).toBeNull();
    expect(screen.queryByTestId('map-callout-access-tideText')).toBeNull();
    expect(screen.getByTestId('map-callout-access-parkingText')).toBeInTheDocument();
  });

  it.each(['PRO_USER', 'LITE_USER', null])('%s makes no request and draws nothing, panel or sheet', async (userRole) => {
    for (const element of [panel({ userRole }), callout({ userRole })]) {
      const view = await mount(element);
      if (screen.queryByTestId('map-sheet-more')) await press('map-sheet-more');
      expect(block()).toBeNull();
      expect(screen.queryByTestId('map-callout-access-loading')).toBeNull();
      expect(screen.queryByTestId('map-callout-access-error')).toBeNull();
      view.unmount();
    }
    expect(fetchLocationNote).not.toHaveBeenCalled();
  });
});

describe('where it shows', () => {
  it.each([
    ['a sunrise', { event: { ...SUNSET_EVENT, eventType: 'SUNRISE' } }],
    ['High water', { event: HIGH_WATER, rating: null }],
    ['an astro night', { event: NIGHT('astro') }],
    ['an aurora night', { event: NIGHT('aur') }],
    ['a wildlife hide in day mode', { location: HIDE, event: null, dayMode: true }],
    ['a wildlife hide on a sunset', { location: HIDE }],
  ])('on %s', async (_name, props) => {
    await mount(panel(props));
    expect(block()).toBeInTheDocument();
  });

  it('not on a past window, which asks nothing either', async () => {
    await mount(panel({ event: PAST }));
    expect(block()).toBeNull();
    expect(screen.queryByTestId('map-callout-access-loading')).toBeNull();
    expect(fetchLocationNote).not.toHaveBeenCalled();
  });

  it('not in the sheet\'s first view, only in the full one', async () => {
    await mount(callout());
    expect(block()).toBeNull();
    expect(fetchLocationNote).not.toHaveBeenCalled();
    await press('map-sheet-more');
    expect(screen.getByTestId('map-sheet-rest')).toContainElement(block());
  });
});

describe('while loading, with none, and when it fails', () => {
  it('shows one quiet line, then nothing when there is no note', async () => {
    let answer;
    fetchLocationNote.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    await mount(panel());
    expect(screen.getByTestId('map-callout-access-loading').textContent).toBe('Loading the access note…');
    expect(block()).toBeNull();
    await act(async () => { answer(null); });
    expect(screen.queryByTestId('map-callout-access-loading')).toBeNull();
    expect(block()).toBeNull();
    expect(screen.queryByTestId('map-callout-access-error')).toBeNull();
  });

  it('says the read failed, never that there is no note, and Try again reads it', async () => {
    fetchLocationNote.mockRejectedValueOnce(new Error('boom'));
    await mount(panel());
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn\'t load the access note');
    expect(block()).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    expect(block()).toBeInTheDocument();
    expect(screen.queryByTestId('map-callout-access-error')).toBeNull();
    expect(fetchLocationNote).toHaveBeenCalledTimes(2);
  });
});

describe('how often it asks', () => {
  it('More, Less, More makes one request', async () => {
    await mount(callout());
    await press('map-sheet-more');
    await press('map-sheet-more');
    expect(block()).toBeNull();
    await press('map-sheet-more');
    expect(block()).toBeInTheDocument();
    expect(fetchLocationNote).toHaveBeenCalledTimes(1);
  });

  it('live, past, live makes one request', async () => {
    const view = await mount(panel());
    await act(async () => { view.rerender(panel({ event: PAST })); });
    expect(block()).toBeNull();
    await act(async () => { view.rerender(panel()); });
    expect(block()).toBeInTheDocument();
    expect(fetchLocationNote).toHaveBeenCalledTimes(1);
  });

  it('a save made in Operations makes the card read again', async () => {
    await mount(panel());
    const writer = renderHook(() => useLocationNote(7));
    await act(async () => {});
    fetchLocationNote.mockClear();
    const next = { ...NOTE, parkingText: 'The farm car park is closed for now.' };
    fetchLocationNote.mockResolvedValue(next);
    saveLocationNote.mockResolvedValue(next);
    await act(async () => { await writer.result.current.save(next); });
    expect(screen.getByTestId('map-callout-access-parkingText')).toHaveTextContent('closed for now');
    expect(fetchLocationNote).toHaveBeenCalledTimes(1);
  });

  const noteFor = (id) => ({ ...NOTE, parkingText: `Park at Example Farm ${id}.` });
  const parking = () => screen.getByTestId('map-callout-access-parkingText');

  it('A, B, A reads each time the place changes and never shows the other place\'s note', async () => {
    fetchLocationNote.mockImplementation((id) => Promise.resolve(noteFor(id)));
    const view = await mount(panel());
    await act(async () => { view.rerender(panel({ location: OTHER })); });
    expect(parking()).toHaveTextContent('Example Farm 8.');
    await act(async () => { view.rerender(panel()); });
    expect(parking()).toHaveTextContent('Example Farm 7.');
    expect(fetchLocationNote.mock.calls).toEqual([[7], [8], [7]]);
  });

  it('a failed read, then another place, then back reads the first again', async () => {
    fetchLocationNote.mockImplementation((id) => Promise.resolve(noteFor(id)));
    fetchLocationNote.mockRejectedValueOnce(new Error('boom'));
    const view = await mount(panel());
    expect(screen.getByTestId('map-callout-access-error')).toBeInTheDocument();
    await act(async () => { view.rerender(panel({ location: OTHER })); });
    expect(screen.queryByTestId('map-callout-access-error')).toBeNull();
    expect(parking()).toHaveTextContent('Example Farm 8.');
    await act(async () => { view.rerender(panel()); });
    expect(screen.queryByTestId('map-callout-access-error')).toBeNull();
    expect(parking()).toHaveTextContent('Example Farm 7.');
    expect(fetchLocationNote).toHaveBeenCalledTimes(3);
  });

  it('a new place drops the earlier place\'s late reply', async () => {
    let late;
    fetchLocationNote.mockImplementation((id) => (id === 7
      ? new Promise((resolve) => { late = resolve; })
      : Promise.resolve({ ...NOTE, parkingText: 'Park on Example Lane.' })));
    const view = await mount(panel());
    await act(async () => { view.rerender(panel({ location: OTHER })); });
    await act(async () => { late(NOTE); });
    expect(screen.getByTestId('map-callout-access-parkingText')).toHaveTextContent('Park on Example Lane.');
    expect(block()).not.toHaveTextContent('Example Farm');
    expect(fetchLocationNote).toHaveBeenLastCalledWith(8);
  });
});

describe('focus after Try again', () => {
  // The card rescues dropped focus to its Close button only while the window has it.
  beforeEach(() => { vi.spyOn(document, 'hasFocus').mockReturnValue(true); });
  afterEach(() => { vi.restoreAllMocks(); });

  const slot = () => screen.getByTestId('map-callout-access-slot');
  const close = () => screen.getByTestId('map-callout-close');

  async function failThenRetry(element) {
    fetchLocationNote.mockRejectedValueOnce(new Error('boom'));
    await mount(element);
    if (screen.queryByTestId('map-sheet-more')) await press('map-sheet-more');
    let answer;
    let refuse;
    fetchLocationNote.mockReturnValueOnce(new Promise((resolve, reject) => { answer = resolve; refuse = reject; }));
    const button = screen.getByTestId('map-callout-access-retry');
    button.focus();
    await press('map-callout-access-retry');
    return { answer, refuse };
  }

  it.each([['the panel', panel], ['the phone sheet', callout]])(
    'in %s it stays in the block while loading and when the note arrives, and both are announced',
    async (_name, card) => {
      const { answer } = await failThenRetry(card());
      expect(screen.getByTestId('map-callout-access-loading')).toBeInTheDocument();
      expect(document.activeElement).toBe(slot());
      expect(slot().querySelector('[role="status"]')).toHaveTextContent('Loading the access note…');
      await act(async () => { answer(NOTE); });
      expect(block()).toBeInTheDocument();
      expect(document.activeElement).toBe(slot());
      expect(slot().querySelector('[role="status"]')).toHaveTextContent('Access note loaded');
    },
  );

  it('stays in the block, and says so, when there turns out to be no note', async () => {
    const { answer } = await failThenRetry(panel());
    await act(async () => { answer(null); });
    expect(block()).toBeNull();
    expect(document.activeElement).toBe(slot());
    expect(document.activeElement).not.toBe(close());
    expect(slot()).toHaveTextContent('No access note for this place');
  });

  it('stays in the block when the read fails again', async () => {
    const { refuse } = await failThenRetry(panel());
    await act(async () => { refuse(new Error('again')); });
    expect(screen.getByTestId('map-callout-access-error')).toBeInTheDocument();
    expect(document.activeElement).toBe(slot());
  });

  it('is never moved by a first load, which can take no focus', async () => {
    let answer;
    fetchLocationNote.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    await mount(panel());
    expect(slot()).not.toHaveAttribute('tabindex');
    expect(document.activeElement).toBe(document.body);
    await act(async () => { answer(NOTE); });
    expect(document.activeElement).toBe(document.body);
    expect(slot().querySelector('[role="status"]')).toHaveTextContent('');
  });
});

describe('Try again\'s size', () => {
  it('takes the docked panel\'s control height, 44px unless the pointer is fine', () => {
    expect(declared('.wf-place-panel .wf-place-access-failed .wf-btn', 'min-height')).toBe('var(--side-ctl-h)');
    expect(declared('.wf-place-panel', '--side-ctl-h')).toBe('44px');
  });
});
