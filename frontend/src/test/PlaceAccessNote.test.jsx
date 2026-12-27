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
import { buildScoreIndex } from '../utils/locationSheet.js';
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

/** A note with one section only, which is shown open: no row to press. */
const PARKING_ONLY = { ...NOTE, beforeText: null, otherHoursText: null, tideText: null };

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
  it('an ADMIN gets the four sections and the served status line, last on the card', async () => {
    await mount(panel());
    expect(screen.getByRole('heading', { name: 'Getting there' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Getting there' })).toBe(block());
    expect(screen.getByTestId('map-callout-access-beforeText')).toHaveTextContent(`Before you set off${NOTE.beforeText}`);
    await press('map-callout-access-row');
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
    await press('map-callout-access-row');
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

  it('not in the sheet\'s first view, only in the full one; the read is made when the card opens', async () => {
    await mount(callout());
    expect(block()).toBeNull();
    expect(fetchLocationNote).toHaveBeenCalledTimes(1);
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
    fetchLocationNote.mockResolvedValue(PARKING_ONLY);
    await mount(panel());
    const writer = renderHook(() => useLocationNote(7));
    await act(async () => {});
    fetchLocationNote.mockClear();
    const next = { ...PARKING_ONLY, parkingText: 'The farm car park is closed for now.' };
    fetchLocationNote.mockResolvedValue(next);
    saveLocationNote.mockResolvedValue(next);
    await act(async () => { await writer.result.current.save(next); });
    expect(screen.getByTestId('map-callout-access-parkingText')).toHaveTextContent('closed for now');
    expect(fetchLocationNote).toHaveBeenCalledTimes(1);
  });

  const noteFor = (id) => ({ ...PARKING_ONLY, parkingText: `Park at Example Farm ${id}.` });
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
      : Promise.resolve({ ...PARKING_ONLY, parkingText: 'Park on Example Lane.' })));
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
      expect(screen.getByRole('heading', { name: 'Getting there' })).toBeInTheDocument();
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

describe('the note\'s layout', () => {
  const row = () => screen.queryByTestId('map-callout-access-row');
  const section = (field) => screen.queryByTestId(`map-callout-access-${field}`);
  const withSections = (fields) => Object.fromEntries(Object.entries(NOTE).map(([key, value]) => (
    [key, key.endsWith('Text') && !fields.includes(key) ? null : value]
  )));

  it('"Before you set off" is whole and the rest sit behind a row made from their names', async () => {
    await mount(panel());
    expect(section('beforeText')).toHaveTextContent(NOTE.beforeText);
    expect(section('parkingText')).toBeNull();
    expect(row()).toHaveTextContent('Parking, outside those hours, tide');
    expect(row()).toHaveAttribute('aria-expanded', 'false');
    await press('map-callout-access-row');
    expect(row()).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(row().getAttribute('aria-controls'))).toContainElement(section('tideText'));
    expect(section('parkingText')).toBeInTheDocument();
    await press('map-callout-access-row');
    expect(section('parkingText')).toBeNull();
  });

  it.each([
    ['one section on its own', ['parkingText'], null],
    ['only "Before you set off"', ['beforeText'], null],
  ])('draws %s open, with no row', async (_name, fields) => {
    fetchLocationNote.mockResolvedValue(withSections(fields));
    await mount(panel());
    expect(row()).toBeNull();
    expect(section(fields[0])).toBeInTheDocument();
  });

  it.each([
    ['"Before" and one other', ['beforeText', 'tideText'], 'Tide'],
    ['two without "Before"', ['parkingText', 'otherHoursText'], 'Parking, outside those hours'],
    ['two without "Before", out of order', ['tideText', 'otherHoursText'], 'Outside those hours, tide'],
  ])('folds %s', async (_name, fields, words) => {
    fetchLocationNote.mockResolvedValue(withSections(fields));
    await mount(panel());
    expect(row()).toHaveTextContent(words);
  });

  it('never cuts a long "Before you set off"', async () => {
    const long = 'The farm track beyond it is private. '.repeat(17).slice(0, 600);
    fetchLocationNote.mockResolvedValue({ ...NOTE, beforeText: long });
    await mount(panel());
    expect(section('beforeText').querySelector('.wf-place-access-text').textContent).toBe(long);
    expect(declared('.wf-place-access-text', '-webkit-line-clamp')).toBeNull();
    expect(declared('.wf-place-access-text', 'overflow')).toBeNull();
  });

  it('keeps the row\'s state across a window step and starts closed for a new place', async () => {
    const view = await mount(panel());
    await press('map-callout-access-row');
    await act(async () => { view.rerender(panel({ event: PAST })); });
    await act(async () => { view.rerender(panel()); });
    expect(row()).toHaveAttribute('aria-expanded', 'true');
    await act(async () => { view.rerender(panel({ location: OTHER })); });
    expect(row()).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps the title while loading, and draws no rule or title for no note', async () => {
    let answer;
    fetchLocationNote.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    await mount(panel());
    expect(screen.getByRole('heading', { name: 'Getting there' })).toBeInTheDocument();
    await act(async () => { answer(null); });
    expect(screen.queryByRole('heading', { name: 'Getting there' })).toBeNull();
    expect(document.querySelector('.wf-place-access')).toBeNull();
  });

  it('comes after the written why', async () => {
    const reasonIndex = buildScoreIndex([{
      locationName: LOCATION.name, date: TODAY, targetType: 'SUNSET', summary: 'A layered western sky.',
    }]);
    await mount(panel({ scoreIndex: reasonIndex }));
    const why = screen.getByTestId('map-callout-reason');
    expect(why.compareDocumentPosition(block()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('the sheet\'s signpost', () => {
  const signpost = () => screen.queryByTestId('map-sheet-signpost');
  const more = () => screen.getByTestId('map-sheet-more');

  it('stands beside "More", which keeps its accessible name and its node when the note arrives', async () => {
    let answer;
    fetchLocationNote.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    await mount(callout());
    const node = more();
    expect(node).toHaveTextContent('More about this place');
    expect(signpost()).toBeNull();
    await act(async () => { answer(NOTE); });
    expect(more()).toBe(node);
    expect(more()).toHaveTextContent('More');
    expect(more()).not.toHaveTextContent('about');
    expect(more()).toHaveAccessibleName('More about this place');
    expect(signpost()).toHaveTextContent('Before you set off');
    expect(signpost()).toHaveAccessibleName('Before you set off: open the access note');
    expect(signpost().parentElement).toBe(node.parentElement);
  });

  it('says "Getting there" when the note has no "Before you set off"', async () => {
    fetchLocationNote.mockResolvedValue(PARKING_ONLY);
    await mount(callout());
    expect(signpost()).toHaveTextContent('Getting there');
    expect(signpost()).toHaveAccessibleName('Getting there: open the access note');
  });

  it('opens the full view, focuses the note\'s title and leaves the toggle alone', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    await mount(callout());
    signpost().focus();
    await press('map-sheet-signpost');
    expect(screen.getByTestId('map-callout')).toHaveAttribute('data-view', 'full');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Getting there' }));
    expect(signpost()).toBeNull();
    expect(more()).toHaveTextContent('Less about this place');
    vi.restoreAllMocks();
  });

  it.each([
    ['a Pro reader', { userRole: 'PRO_USER' }, NOTE],
    ['a Lite reader', { userRole: 'LITE_USER' }, NOTE],
    ['a past window', { event: PAST }, NOTE],
    ['no note', {}, null],
  ])('is absent for %s, and the button says "More about this place"', async (_name, props, note) => {
    fetchLocationNote.mockResolvedValue(note);
    await mount(callout(props));
    expect(signpost()).toBeNull();
    expect(more()).toHaveTextContent('More about this place');
    expect(more()).not.toHaveAttribute('aria-label');
  });

  it.each([
    ['loading', () => new Promise(() => {})],
    ['failed', () => Promise.reject(new Error('boom'))],
  ])('is absent while %s', async (_name, answer) => {
    fetchLocationNote.mockImplementation(answer);
    await mount(callout());
    expect(signpost()).toBeNull();
    expect(more()).toHaveTextContent('More about this place');
  });
});

describe('the panel\'s signpost', () => {
  let observers;
  const signpost = () => screen.queryByTestId('map-callout-signpost');
  const see = async (inView) => {
    await act(async () => { observers.forEach((o) => o.run([{ isIntersecting: inView }])); });
  };
  const watch = () => {
    observers = [];
    vi.stubGlobal('IntersectionObserver', class {
      constructor(run, options) { this.run = run; this.options = options; }

      observe(node) { this.node = node; observers.push(this); }

      disconnect() { observers = observers.filter((o) => o !== this); }
    });
  };
  afterEach(() => vi.unstubAllGlobals());

  it('is directly above the go button, at once where there is no IntersectionObserver', async () => {
    await mount(panel());
    expect(signpost()).toHaveTextContent('Before you set off');
    expect(signpost()).toHaveAccessibleName('Before you set off: open the access note');
    expect(signpost().nextElementSibling).toBe(screen.getByTestId('map-callout-go'));
  });

  it('is not drawn until the observer answers, and hidden while the title is on screen', async () => {
    watch();
    await mount(panel());
    expect(signpost()).toBeNull();
    expect(observers[0].node).toBe(screen.getByRole('heading', { name: 'Getting there' }));
    expect(observers[0].options.root).toBe(screen.getByTestId('map-callout-scroll'));
    // Reaches far above the scroller, so a title scrolled past still counts as seen.
    expect(observers[0].options.rootMargin).toBe('100000px 0px 0px 0px');
    await see(false);
    expect(signpost()).toBeInTheDocument();
    await see(true);
    expect(signpost()).toBeNull();
  });

  it('stays while it holds focus, and goes when focus leaves it', async () => {
    watch();
    await mount(panel());
    await see(false);
    act(() => signpost().focus());
    await see(true);
    expect(signpost()).toBeInTheDocument();
    act(() => signpost().blur());
    expect(signpost()).toBeNull();
  });

  it('stays through a window blur, which leaves it the active element', async () => {
    watch();
    await mount(panel());
    await see(false);
    act(() => signpost().focus());
    await see(true);
    // Alt-Tab: the button gets a focusout but document.activeElement does not move.
    fireEvent.focusOut(signpost());
    expect(signpost()).toBeInTheDocument();
    expect(document.activeElement).toBe(signpost());
  });

  it('forgets focus when another place takes the signpost away', async () => {
    watch();
    const view = await mount(panel());
    await see(false);
    act(() => signpost().focus());
    let reply;
    fetchLocationNote.mockReturnValue(new Promise((resolve) => { reply = resolve; }));
    await act(async () => { view.rerender(panel({ location: OTHER })); });
    expect(signpost()).toBeNull();
    await act(async () => { reply(NOTE); });
    await see(true);
    expect(screen.getByRole('heading', { name: 'Getting there' })).toBeInTheDocument();
    expect(signpost()).toBeNull();
  });

  it('press focuses the note\'s title', async () => {
    await mount(panel());
    await press('map-callout-signpost');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Getting there' }));
  });

  it('follows the title when a past window gives way to a live one', async () => {
    watch();
    const view = await mount(panel());
    await act(async () => { view.rerender(panel({ event: PAST })); });
    expect(signpost()).toBeNull();
    await act(async () => { view.rerender(panel()); });
    expect(observers.at(-1).node).toBe(screen.getByRole('heading', { name: 'Getting there' }));
    await see(false);
    expect(signpost()).toBeInTheDocument();
  });

  it.each([
    ['a Pro reader', { userRole: 'PRO_USER' }, NOTE],
    ['a Lite reader', { userRole: 'LITE_USER' }, NOTE],
    ['a past window', { event: PAST }, NOTE],
    ['no note', {}, null],
  ])('is absent for %s', async (_name, props, note) => {
    fetchLocationNote.mockResolvedValue(note);
    await mount(panel(props));
    expect(signpost()).toBeNull();
  });
});

describe('one read per place', () => {
  it.each([['the panel', panel], ['the sheet', callout]])('%s asks once on open and across window steps', async (_n, card) => {
    const view = await mount(card());
    expect(fetchLocationNote.mock.calls).toEqual([[7]]);
    await act(async () => { view.rerender(card({ event: { ...SUNSET_EVENT, eventType: 'SUNRISE', id: 'x' } })); });
    await act(async () => { view.rerender(card({ event: PAST })); });
    await act(async () => { view.rerender(card()); });
    expect(fetchLocationNote.mock.calls).toEqual([[7]]);
  });

  it('asks for a hide\'s day card, which has no window', async () => {
    await mount(callout({ location: HIDE, event: null, dayMode: true }));
    expect(fetchLocationNote.mock.calls).toEqual([[9]]);
  });

  it('asks nothing where no card is drawn', async () => {
    await mount(panel({ event: null }));
    expect(screen.queryByTestId('map-callout')).toBeNull();
    expect(fetchLocationNote).not.toHaveBeenCalled();
  });
});

describe('Try again\'s size', () => {
  it('takes the docked panel\'s control height, 44px unless the pointer is fine', () => {
    expect(declared('.wf-place-panel .wf-place-access-failed .wf-btn', 'min-height')).toBe('var(--side-ctl-h)');
    expect(declared('.wf-place-panel', '--side-ctl-h')).toBe('44px');
  });
});
