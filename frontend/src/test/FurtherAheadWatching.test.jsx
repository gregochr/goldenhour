import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('../api/areasApi.js', () => ({ fetchAreaDirectory: vi.fn(), fetchAreaOutlook: vi.fn() }));
vi.mock('../api/favouritesApi.js', () => ({ fetchFavourites: vi.fn(), setFavourite: vi.fn() }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

import { fetchFavourites, setFavourite } from '../api/favouritesApi.js';
import FurtherAhead from '../components/FurtherAhead.jsx';
import { FavouritesContext, FavouritesProvider } from '../context/FavouritesContext.jsx';
import { favouritesValue, withFavourites } from './favouritesKit.jsx';

/**
 * Watched dates in the one chronological list (strip-back-plan.md, SB3): a watched entry stays in its month, marked, and
 * starts open; a watch the served feed no longer names is a muted row in its date's month. There is no Watching group.
 */

const TODAY = '2026-08-09';
const PERSEIDS = 'meteor:2026-08-12:2026-08-12';
const SPRING = 'spring-tide:2026-08-12:2026-08-13';
const MOON = 'supermoon:2026-08-20:2026-08-20';

const wireEntry = (over = {}) => ({
  id: PERSEIDS,
  type: 'meteor',
  startDate: '2026-08-12',
  endDate: '2026-08-12',
  kind: 'ALMANAC',
  family: 'night-sky',
  title: 'Perseids',
  superlative: null,
  metric: '~100/hr',
  prose: null,
  facts: [],
  threshold: null,
  action: { label: 'Show dark-sky spots for 12 Aug →', kind: 'dark-sky-spots', date: '2026-08-12' },
  ...over,
});

const ENTRIES = [
  wireEntry(),
  wireEntry({
    id: SPRING, type: 'spring-tide', family: 'coastal', title: 'Spring tide run', metric: null,
    endDate: '2026-08-13', action: { label: 'Show coastal spots for 12 Aug →', kind: 'coastal-spots', date: '2026-08-12' },
  }),
  wireEntry({
    id: MOON, type: 'supermoon', family: 'sun-moon', title: 'Supermoon', metric: null, startDate: '2026-08-20',
    endDate: '2026-08-20', action: { label: 'Show coastal spots for 20 Aug →', kind: 'coastal-spots', date: '2026-08-20' },
  }),
];
const COUNTS = { fixed: 3, forecast: 0, byFamily: { 'night-sky': 1, coastal: 1, 'sun-moon': 1 } };

const pane = (props = {}) => (
  <FurtherAhead
    id="further-ahead-section"
    headingId="further-ahead-h"
    status="ready"
    events={{ entries: ENTRIES, counts: COUNTS }}
    todayStr={TODAY}
    onRetry={vi.fn()}
    onGoToPlan={vi.fn()}
    onShowOnMap={vi.fn()}
    {...props}
  />
);

const ids = (scope) => within(scope).getAllByTestId('coming-up-entry').map((entry) => entry.getAttribute('data-entry-id'));
const allIds = () => screen.getAllByTestId('coming-up-entry').map((entry) => entry.getAttribute('data-entry-id'));
const entryEl = (entryId) => document.querySelector(`[data-entry-id="${entryId}"]`);
const rowOf = (entryId) => entryEl(entryId).querySelector('[data-testid="coming-up-row"]');
const toggleOf = (entryId) => entryEl(entryId)?.querySelector('[data-testid="coming-up-watch-toggle"]');
const chip = (id) => screen.getAllByTestId('coming-up-chip').find((c) => c.getAttribute('data-chip') === id);
const rules = () => screen.getAllByTestId('coming-up-month').map((rule) => rule.textContent);
const lists = () => screen.getAllByTestId('coming-up-list');
const unlistedKeys = () => screen.queryAllByTestId('watching-unlisted').map((row) => row.getAttribute('data-watch-key'));
const stops = () => screen.getAllByTestId('watching-unlisted-stop');

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.clearAllMocks();
});

describe('A watched entry, marked in its own month', () => {
  it('is drawn nowhere but its month: no Watching group, no second copy', () => {
    render(withFavourites(pane(), { dates: ['spring-tide:2026-08-12'] }));
    expect(screen.queryByTestId('further-ahead-watching')).toBeNull();
    expect(screen.queryByTestId('further-ahead-watching-heading')).toBeNull();
    expect(screen.queryByTestId('watching-list')).toBeNull();
    expect(screen.queryByTestId('watching-month')).toBeNull();
    expect(allIds()).toEqual([PERSEIDS, SPRING, MOON]);
    expect(document.querySelectorAll(`[data-entry-id="${SPRING}"]`)).toHaveLength(1);
    expect(within(lists()[0]).getAllByTestId('coming-up-entry')).toHaveLength(3);
  });

  it('wears the bookmark mark and a spoken "watching," in its row name, and the others do not', () => {
    render(withFavourites(pane(), { dates: ['spring-tide:2026-08-12'] }));
    const row = rowOf(SPRING);
    expect(entryEl(SPRING)).toHaveAttribute('data-watched', 'true');
    expect(row.querySelector('[data-testid="bookmark-mark"]')).not.toBeNull();
    expect(row).toHaveAccessibleName(/watching,\s*Spring tide run/);
    for (const other of [PERSEIDS, MOON]) {
      expect(entryEl(other)).not.toHaveAttribute('data-watched');
      expect(rowOf(other).querySelector('[data-testid="bookmark-mark"]')).toBeNull();
      expect(rowOf(other)).not.toHaveAccessibleName(/watching/);
    }
  });

  it('starts open, while every unwatched row starts closed', () => {
    render(withFavourites(pane(), { dates: ['spring-tide:2026-08-12'] }));
    expect(entryEl(SPRING)).toHaveAttribute('data-open', 'true');
    expect(rowOf(SPRING)).toHaveAttribute('aria-expanded', 'true');
    expect(toggleOf(SPRING)).toHaveAccessibleName('Watching');
    expect(entryEl(PERSEIDS)).toHaveAttribute('data-open', 'false');
    expect(entryEl(MOON)).toHaveAttribute('data-open', 'false');
  });

  it('can be closed by the reader, and stays closed', () => {
    render(withFavourites(pane(), { dates: ['spring-tide:2026-08-12'] }));
    fireEvent.click(rowOf(SPRING));
    expect(entryEl(SPRING)).toHaveAttribute('data-open', 'false');
    expect(entryEl(SPRING)).toHaveAttribute('data-watched', 'true');
  });

  it('a drifted stored key still finds its entry, and both watched rows are marked in date order', () => {
    render(withFavourites(pane(), { dates: ['supermoon:2026-08-20', 'king-tide:2026-08-10'] }));
    // The king-tide watch drifted onto the spring-tide run (same family, within the tolerance).
    expect(allIds()).toEqual([PERSEIDS, SPRING, MOON]);
    expect(entryEl(SPRING)).toHaveAttribute('data-watched', 'true');
    expect(entryEl(MOON)).toHaveAttribute('data-watched', 'true');
    expect(entryEl(PERSEIDS)).not.toHaveAttribute('data-watched');
  });

  it('is not marked for a Lite reader, while the list has not landed, or when it failed', () => {
    for (const options of [{}, { status: 'locked' }, { status: 'loading' }, { status: 'error' }, { status: 'off' }]) {
      const { unmount } = render(withFavourites(pane(), options));
      expect(document.querySelector('[data-watched]')).toBeNull();
      expect(entryEl(SPRING)).toHaveAttribute('data-open', 'false');
      unmount();
    }
  });

  it('is an entry a lane draws (graduated): neither listed nor marked anywhere', () => {
    render(withFavourites(pane({ graduatedIds: new Set([MOON]) }), { dates: ['supermoon:2026-08-20'] }));
    expect(document.querySelector(`[data-entry-id="${MOON}"]`)).toBeNull();
    expect(screen.queryByTestId('watching-unlisted')).toBeNull();
  });

  it('is a tide run a lane draws: it stays listed, marked and open (runs never graduate)', () => {
    render(withFavourites(pane({ graduatedIds: new Set([SPRING]) }), { dates: ['spring-tide:2026-08-12'] }));
    expect(entryEl(SPRING)).toHaveAttribute('data-watched', 'true');
    expect(entryEl(SPRING)).toHaveAttribute('data-open', 'true');
    expect(screen.queryByTestId('watching-unlisted')).toBeNull();
  });
});

describe('A watched entry shows under every filter', () => {
  it('stays in its month when the filter would hide it, while an unwatched one goes', () => {
    render(withFavourites(pane(), { dates: ['spring-tide:2026-08-12'] }));
    fireEvent.click(chip('night-sky'));
    expect(chip('night-sky')).toHaveAttribute('aria-pressed', 'true');
    expect(allIds()).toEqual([PERSEIDS, SPRING]);
    expect(entryEl(SPRING)).toHaveAttribute('data-watched', 'true');
    expect(entryEl(MOON)).toBeNull();
  });

  it('shows the watched entry in its month under a filter matching one other entry', () => {
    localStorage.setItem('furtherAheadFilter', 'coastal');
    render(withFavourites(pane(), { dates: ['meteor:2026-08-12'] }));
    expect(allIds()).toEqual([PERSEIDS, SPRING]);
    expect(rules()).toEqual(['Aug2026']);
  });

  it('with every entry watched there is no false empty line, and the chips stay', () => {
    render(withFavourites(pane(), { dates: ['meteor:2026-08-12', 'spring-tide:2026-08-12', 'supermoon:2026-08-20'] }));
    expect(allIds()).toHaveLength(3);
    expect(screen.queryByTestId('coming-up-empty')).toBeNull();
    expect(screen.queryByTestId('coming-up-filter-empty')).toBeNull();
    expect(screen.getByTestId('coming-up-chips')).toBeInTheDocument();
  });
});

describe('Watching, one key for one entry', () => {
  const KING = 'king-tide:2026-08-14:2026-08-15';
  const entries = [...ENTRIES, wireEntry({
    id: KING, type: 'king-tide', family: 'coastal', title: 'King tide run', metric: null, startDate: '2026-08-14',
    endDate: '2026-08-15', action: { label: 'Show coastal spots for 14 Aug →', kind: 'coastal-spots', date: '2026-08-14' },
  })];

  it('marks only the entry the key is bound to, and the other entry\'s toggle stays "Watch this date"', () => {
    render(withFavourites(pane({ events: { entries, counts: COUNTS } }), { dates: ['spring-tide:2026-08-12'] }));
    expect(entryEl(SPRING)).toHaveAttribute('data-watched', 'true');
    expect(entryEl(KING)).not.toHaveAttribute('data-watched');
    fireEvent.click(rowOf(KING));
    expect(toggleOf(KING)).toHaveAccessibleName('Watch this date');
    expect(toggleOf(SPRING)).toHaveAccessibleName('Watching');
  });
});

describe('Watching, two overlapping runs each watched by their own key', () => {
  const EARLY = 'king-tide:2026-08-12:2026-08-16';
  const LATE = 'king-tide:2026-08-15:2026-08-18';
  const entries = [
    wireEntry({
      id: EARLY, type: 'king-tide', family: 'coastal', title: 'Early run', metric: null, endDate: '2026-08-16',
      action: { label: 'Show coastal spots for 12 Aug →', kind: 'coastal-spots', date: '2026-08-12' },
    }),
    wireEntry({
      id: LATE, type: 'king-tide', family: 'coastal', title: 'Late run', metric: null, startDate: '2026-08-15',
      endDate: '2026-08-18', action: { label: 'Show coastal spots for 15 Aug →', kind: 'coastal-spots', date: '2026-08-15' },
    }),
  ];
  const watched = (dates) => {
    render(withFavourites(pane({ events: { entries, counts: COUNTS } }), { dates }));
    return [...document.querySelectorAll('[data-watched="true"]')].map((el) => el.getAttribute('data-entry-id'));
  };

  it('the later run can be watched on its own: its key is its own, not the earlier run\'s', () => {
    expect(watched(['king-tide:2026-08-15'])).toEqual([LATE]);
    expect(toggleOf(LATE)).toHaveAccessibleName('Watching');
    fireEvent.click(rowOf(EARLY));
    expect(toggleOf(EARLY)).toHaveAccessibleName('Watch this date');
  });

  it('the earlier run on its own, and then both', () => {
    expect(watched(['king-tide:2026-08-12'])).toEqual([EARLY]);
    cleanup();
    expect(watched(['king-tide:2026-08-12', 'king-tide:2026-08-15'])).toEqual([EARLY, LATE]);
  });
});

describe('Watching, the watches the served feed no longer names', () => {
  const dates = ['meteor:2026-09-14', 'king-tide:2026-10-05'];

  it('is a muted one-line row each, [date] · title · no longer listed, with a real Stop watching button', () => {
    render(withFavourites(pane(), { dates }));
    const rows = screen.getAllByTestId('watching-unlisted');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/^Mon 14 Sep.*Meteor shower.*no longer listed/);
    expect(rows[0].querySelector('[data-testid="bookmark-mark"]')).not.toBeNull();
    expect(rows[0]).toHaveAttribute('role', 'listitem');
    expect(rows[0]).toHaveAttribute('data-watch-key', 'meteor:2026-09-14');
    expect(rows[1]).toHaveTextContent(/^Mon 5 Oct.*King tide.*no longer listed/);
    // The · is decoration: a screen reader gets a comma in its place.
    const dot = [...rows[0].querySelectorAll('[aria-hidden="true"]')].find((node) => node.textContent.trim() === '·');
    expect(dot).toBeTruthy();
    expect(dot.nextElementSibling).toHaveTextContent(',');
    expect(dot.nextElementSibling).toHaveClass('sr-only');
    expect(rows[0].textContent).toContain('watching, ');
    const stop = within(rows[0]).getByRole('button', { name: 'Stop watching Meteor shower, 14 Sept' });
    expect(stop).toHaveTextContent('Stop watching');
  });

  it('sits in its own date\'s month, in date order with that month\'s entries', () => {
    render(withFavourites(pane(), { dates: ['equinox:2026-08-10', 'equinox:2026-08-15'] }));
    const children = [...lists()[0].children]
      .map((node) => node.getAttribute('data-entry-id') ?? node.getAttribute('data-watch-key'));
    expect(children).toEqual(['equinox:2026-08-10', PERSEIDS, SPRING, 'equinox:2026-08-15', MOON]);
  });

  it('is not drawn before the feed has arrived, and a served-but-graduated entry is never "no longer listed"', () => {
    render(withFavourites(pane({ status: 'loading', events: null }), { dates }));
    expect(screen.queryByTestId('watching-unlisted')).toBeNull();
    const { unmount } = render(withFavourites(
      pane({ graduatedIds: new Set([MOON]) }), { dates: ['supermoon:2026-08-20'] },
    ));
    expect(screen.queryByTestId('watching-unlisted')).toBeNull();
    unmount();
    // A lane-carried tide run is listed, so it is no more "no longer listed" than a graduated one.
    render(withFavourites(pane({ graduatedIds: new Set([SPRING]) }), { dates: ['spring-tide:2026-08-12'] }));
    expect(screen.queryByTestId('watching-unlisted')).toBeNull();
    expect(entryEl(SPRING)).not.toBeNull();
  });

  it('is not drawn for a date that has passed', () => {
    render(withFavourites(pane(), { dates: ['meteor:2026-08-01'] }));
    expect(screen.queryByTestId('watching-unlisted')).toBeNull();
  });

  it('shows under every filter, whatever the chip says', () => {
    render(withFavourites(pane(), { dates: ['equinox:2026-08-10'] }));
    for (const id of ['all', 'coastal', 'night-sky', 'sun-moon']) {
      fireEvent.click(chip(id));
      expect(chip(id)).toHaveAttribute('aria-pressed', 'true');
      expect(unlistedKeys()).toEqual(['equinox:2026-08-10']);
    }
  });

  it('shows under a remembered filter whose chip is hidden, with nothing else listed (no empty note)', () => {
    localStorage.setItem('furtherAheadFilter', 'air-dust');
    render(withFavourites(pane({ events: { entries: [], counts: { fixed: 0, forecast: 0, byFamily: {} } } }), { dates }));
    expect(unlistedKeys()).toEqual(dates);
    expect(screen.queryByTestId('coming-up-empty')).toBeNull();
  });

  it('un-watches that key through the provider', () => {
    const value = favouritesValue({ dates });
    render(<FavouritesContext.Provider value={value}>{pane()}</FavouritesContext.Provider>);
    fireEvent.click(stops()[0]);
    expect(value.setStar).toHaveBeenCalledWith('date', 'meteor:2026-09-14', 'Meteor shower, 14 Sept', false);
  });

  it('⚠️ Stop watching focuses the next unlisted row\'s button; the last row on the page falls back to the heading', () => {
    const { rerender } = render(withFavourites(pane(), { dates: [...dates, 'supermoon:2026-11-01'] }));
    // The provider is a spy, so the removal is applied by re-rendering with the shorter list.
    stops()[0].focus();
    fireEvent.click(stops()[0]);
    rerender(withFavourites(pane(), { dates: ['king-tide:2026-10-05', 'supermoon:2026-11-01'] }));
    expect(document.activeElement).toBe(stops()[0]);
    expect(document.activeElement.closest('[data-watch-key]')).toHaveAttribute('data-watch-key', 'king-tide:2026-10-05');
    fireEvent.click(stops()[1]);
    rerender(withFavourites(pane(), { dates: ['king-tide:2026-10-05'] }));
    expect(document.activeElement).toBe(screen.getByTestId('further-ahead-heading'));
  });

  it('⚠️ Stop watching with an entry row next focuses that entry\'s row', () => {
    const { rerender } = render(withFavourites(pane(), { dates: ['equinox:2026-08-10'] }));
    // The unlisted 10 Aug row sits before Perseids, so Perseids' row takes focus.
    fireEvent.click(stops()[0]);
    rerender(withFavourites(pane(), { dates: [] }));
    expect(document.activeElement).toBe(rowOf(PERSEIDS));
  });

  it('⚠️ Stop watching the last row on the page focuses the Further ahead heading, never the body', () => {
    const { rerender } = render(withFavourites(pane(), { dates: ['meteor:2026-09-14'] }));
    fireEvent.click(stops()[0]);
    rerender(withFavourites(pane(), { dates: [] }));
    expect(screen.queryByTestId('watching-unlisted')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('further-ahead-heading'));
    expect(document.activeElement).toHaveAttribute('data-focus-fallback', 'further-ahead');
  });

  it('⚠️ Stop watching an unlisted row when the next row is in a later month', () => {
    const initial = ['meteor:2026-09-14', 'king-tide:2026-10-05'];
    const { rerender } = render(withFavourites(pane(), { dates: initial }));
    expect(rules()).toEqual(['Aug2026', 'Sept2026', 'Oct2026']);
    stops()[0].focus();
    fireEvent.click(stops()[0]);
    rerender(withFavourites(pane(), { dates: ['king-tide:2026-10-05'] }));
    expect(document.activeElement.closest('[data-watch-key]')).toHaveAttribute('data-watch-key', 'king-tide:2026-10-05');
  });

  it('forgets an owed focus once its time has passed, so a late removal does not steal it', () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(withFavourites(pane(), { dates: ['meteor:2026-09-14'] }));
      fireEvent.click(stops()[0]);
      vi.advanceTimersByTime(2000);
      // The provider was a spy and nothing changed; a removal that lands late owes nothing now.
      rerender(withFavourites(pane(), { dates: [] }));
      expect(document.activeElement).toBe(document.body);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Watching with the real provider: nothing moves', () => {
  const served = (dates) => ({ places: [], areas: [], locationIds: [], dates: dates.map((key) => ({ key, createdAt: 't' })) });

  const mount = async (initial = []) => {
    fetchFavourites.mockResolvedValue(served(initial));
    render(<FavouritesProvider pro>{pane()}</FavouritesProvider>);
    await waitFor(() => expect(entryEl(PERSEIDS)).not.toBeNull());
    if (initial.length > 0) await waitFor(() => expect(entryEl(PERSEIDS)).toHaveAttribute('data-watched', 'true'));
  };

  const remount = (props) => render(<FavouritesProvider pro>{pane(props)}</FavouritesProvider>);
  const openAndWatch = async () => {
    setFavourite.mockResolvedValue(served(['meteor:2026-08-12']));
    fetchFavourites.mockResolvedValue(served([]));
    const { rerender } = remount();
    await waitFor(() => expect(entryEl(PERSEIDS)).not.toBeNull());
    fireEvent.click(rowOf(PERSEIDS));
    const before = toggleOf(PERSEIDS);
    before.focus();
    await act(async () => { fireEvent.click(before); });
    return { rerender };
  };
  const graduate = (rerender) => act(async () => {
    rerender(<FavouritesProvider pro>{pane({ graduatedIds: new Set([PERSEIDS]) })}</FavouritesProvider>);
  });

  it('⚠️ a watch whose entry graduates to a lane as it lands: focus goes to the Further ahead heading, never the body', async () => {
    const { rerender } = await openAndWatch();
    expect(document.activeElement).toBe(toggleOf(PERSEIDS));
    await graduate(rerender);
    expect(entryEl(PERSEIDS)).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('further-ahead-heading'));
  });

  it('a reader who has moved focus elsewhere is not pulled back when the entry graduates', async () => {
    const { rerender } = await openAndWatch();
    const elsewhere = chip('coastal');
    elsewhere.focus();
    await graduate(rerender);
    expect(document.activeElement).toBe(elsewhere);
  });

  it('⚠️ pressing Watch in an opened row leaves the row where it is, open, with focus on the same toggle', async () => {
    setFavourite.mockResolvedValue(served(['meteor:2026-08-12']));
    await mount();
    fireEvent.click(rowOf(PERSEIDS));
    const before = toggleOf(PERSEIDS);
    before.focus();
    const order = allIds();
    await act(async () => { fireEvent.click(before); });
    expect(entryEl(PERSEIDS)).toHaveAttribute('data-watched', 'true');
    expect(allIds()).toEqual(order);
    expect(entryEl(PERSEIDS)).toHaveAttribute('data-open', 'true');
    expect(toggleOf(PERSEIDS)).toBe(before);
    expect(before.isConnected).toBe(true);
    expect(document.activeElement).toBe(before);
    expect(before).toHaveAccessibleName('Watching');
    expect(screen.getByTestId('undo-toast-status'))
      .toHaveTextContent('Watching Perseids, 12 Aug. Its row is marked in Further ahead.');
  });

  it('⚠️ un-watching a watched (open by default) row never closes the panel holding focus', async () => {
    setFavourite.mockResolvedValue(served([]));
    await mount(['meteor:2026-08-12']);
    expect(entryEl(PERSEIDS)).toHaveAttribute('data-open', 'true');
    const toggle = toggleOf(PERSEIDS);
    toggle.focus();
    await act(async () => { fireEvent.click(toggle); });
    expect(entryEl(PERSEIDS)).not.toHaveAttribute('data-watched');
    // The default flipped to closed, but the row's open state was stored as the reader's own press first.
    expect(entryEl(PERSEIDS)).toHaveAttribute('data-open', 'true');
    expect(toggleOf(PERSEIDS)).toBe(toggle);
    expect(document.activeElement).toBe(toggle);
    expect(toggle).toHaveAccessibleName('Watch this date');
    expect(screen.getByTestId('undo-toast-status')).toHaveTextContent('Stopped watching Perseids, 12 Aug.');
  });

  it('stores the open state as the reader\'s own press when the Watch control changes the dates', async () => {
    setFavourite.mockResolvedValue(served(['meteor:2026-08-12']));
    await mount();
    fireEvent.click(rowOf(PERSEIDS));
    await act(async () => { fireEvent.click(toggleOf(PERSEIDS)); });
    expect(JSON.parse(sessionStorage.getItem('comingUpEntryOpen'))).toMatchObject({ [PERSEIDS]: true });
  });

  it('⚠️ Undo after a watch un-watches it and leaves the row open, with focus on the page', async () => {
    setFavourite.mockResolvedValueOnce(served(['meteor:2026-08-12'])).mockResolvedValueOnce(served([]));
    await mount();
    fireEvent.click(rowOf(PERSEIDS));
    const toggle = toggleOf(PERSEIDS);
    toggle.focus();
    await act(async () => { fireEvent.click(toggle); });
    await act(async () => { fireEvent.click(screen.getByTestId('undo-toast-undo')); });
    expect(setFavourite).toHaveBeenLastCalledWith('date', 'meteor:2026-08-12', false);
    await waitFor(() => expect(entryEl(PERSEIDS)).not.toHaveAttribute('data-watched'));
    expect(entryEl(PERSEIDS)).toHaveAttribute('data-open', 'true');
    expect(document.activeElement).not.toBe(document.body);
  });

  it('a Lite reader\'s door press moves nothing and owes no focus', async () => {
    render(withFavourites(pane(), { status: 'locked' }));
    fireEvent.click(rowOf(PERSEIDS));
    const door = entryEl(PERSEIDS).querySelector('[data-testid="coming-up-watch-toggle-locked"]');
    const elsewhere = chip('all');
    fireEvent.click(door);
    elsewhere.focus();
    await act(async () => {});
    expect(document.activeElement).toBe(elsewhere);
    expect(entryEl(PERSEIDS)).toHaveAttribute('data-open', 'true');
  });

  it('Undo after removing an unlisted row restores the row', async () => {
    setFavourite.mockResolvedValueOnce(served([])).mockResolvedValueOnce(served(['meteor:2026-09-14']));
    fetchFavourites.mockResolvedValue(served(['meteor:2026-09-14']));
    render(<FavouritesProvider pro>{pane()}</FavouritesProvider>);
    const stop = await screen.findByTestId('watching-unlisted-stop');
    stop.focus();
    await act(async () => { fireEvent.click(stop); });
    expect(screen.queryByTestId('watching-unlisted')).toBeNull();
    await act(async () => { fireEvent.click(screen.getByTestId('undo-toast-undo')); });
    const back = await screen.findByTestId('watching-unlisted-stop');
    expect(back.isConnected).toBe(true);
    expect(unlistedKeys()).toEqual(['meteor:2026-09-14']);
  });
});

describe('Watching, a month rule above each month', () => {
  const at = (type, family, startDate, endDate = startDate) => wireEntry({
    id: `${type}:${startDate}:${endDate}`,
    type,
    family,
    title: type,
    metric: null,
    startDate,
    endDate,
    action: { label: `Show spots for ${startDate} →`, kind: 'coastal-spots', date: startDate },
  });
  const DEC = at('supermoon', 'sun-moon', '2026-12-10');
  const CROSS = at('spring-tide', 'coastal', '2026-12-28', '2027-01-03');
  const JAN = at('meteor', 'night-sky', '2027-01-04');
  const FEB = at('supermoon', 'sun-moon', '2027-02-05');
  const feed = (...entries) => pane({ events: { entries, counts: COUNTS } });

  it('keeps a watched entry under its own month rule, with the month lists named for the month', () => {
    render(withFavourites(feed(DEC, JAN), { dates: ['supermoon:2026-12-10', 'meteor:2027-01-04'] }));
    expect(rules()).toEqual(['Dec2026', 'Jan2027']);
    expect(lists().map((list) => list.getAttribute('aria-label'))).toEqual(['Dec 2026', 'Jan 2027']);
    expect(ids(lists()[0])).toEqual([DEC.id]);
    expect(ids(lists()[1])).toEqual([JAN.id]);
    const [decRule, janRule] = screen.getAllByTestId('coming-up-month');
    expect(decRule).toHaveAttribute('data-first', 'true');
    expect(janRule).not.toHaveAttribute('data-first');
  });

  it('puts a run that crosses a month under the month it starts in', () => {
    render(withFavourites(feed(CROSS, JAN), { dates: ['spring-tide:2026-12-28'] }));
    expect(rules()).toEqual(['Dec2026', 'Jan2027']);
    expect(ids(lists()[0])).toEqual([CROSS.id]);
  });

  it('puts a "no longer listed" row in its own date\'s month, in date order with that month\'s entries', () => {
    render(withFavourites(feed(DEC), { dates: ['supermoon:2026-12-10', 'meteor:2026-12-20'] }));
    expect(rules()).toEqual(['Dec2026']);
    const children = [...lists()[0].children].map((node) => node.getAttribute('data-testid'));
    expect(children).toEqual(['coming-up-entry', 'watching-unlisted']);
    expect(unlistedKeys()).toEqual(['meteor:2026-12-20']);
  });

  it('gives an unlisted-only month its rule, even BETWEEN two entry months, in order', () => {
    render(withFavourites(feed(DEC, FEB), {
      dates: ['supermoon:2026-12-10', 'meteor:2027-01-20', 'supermoon:2027-02-05'],
    }));
    expect(rules()).toEqual(['Dec2026', 'Jan2027', 'Feb2027']);
    expect(ids(lists()[0])).toEqual([DEC.id]);
    expect(within(lists()[1]).queryAllByTestId('coming-up-entry')).toHaveLength(0);
    expect(within(lists()[1]).getByTestId('watching-unlisted')).toHaveAttribute('data-watch-key', 'meteor:2027-01-20');
    expect(ids(lists()[2])).toEqual([FEB.id]);
  });

  it('Stop watching on an unlisted row in the second month focuses the next unlisted row down the page', () => {
    const initial = ['meteor:2026-12-20', 'meteor:2027-01-20', 'king-tide:2027-01-25', 'meteor:2027-02-20'];
    const { rerender } = render(withFavourites(feed(DEC), { dates: initial }));
    expect(rules()).toEqual(['Dec2026', 'Jan2027', 'Feb2027']);
    const stop = stops()[1];
    stop.focus();
    fireEvent.click(stop);
    expect(screen.getAllByTestId('watching-unlisted')[1]).toHaveAttribute('data-watch-key', 'meteor:2027-01-20');
    rerender(withFavourites(feed(DEC), { dates: initial.filter((key) => key !== 'meteor:2027-01-20') }));
    expect(document.activeElement.closest('[data-watch-key]')).toHaveAttribute('data-watch-key', 'king-tide:2027-01-25');
  });
});
