import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import FurtherAhead from '../components/FurtherAhead.jsx';
import { COMING_UP_OPEN_KEY } from '../utils/comingUpOpen.js';
import { withFavourites } from './favouritesKit.jsx';

/**
 * One-line rows that open (strip-back-plan.md, SB3): every row starts closed except a watched one, the row is the
 * button, a press is remembered for the session, and the tags a closed row carries.
 */
const TODAY = '2026-11-03';

const wireEntry = (over = {}) => ({
  id: 'meteor:2026-11-17:2026-11-17',
  type: 'meteor',
  startDate: '2026-11-17',
  endDate: '2026-11-17',
  kind: 'ALMANAC',
  family: 'night-sky',
  title: 'Leonids',
  superlative: null,
  metric: null,
  prose: 'The Leonids peak, a few meteors an hour.',
  facts: [],
  threshold: null,
  action: { label: 'Show dark-sky spots for 17 Nov', kind: 'dark-sky-spots', date: '2026-11-17' },
  ...over,
});

const NEAR = wireEntry({ id: 'near', title: 'Near entry', startDate: '2026-11-05', endDate: '2026-11-05', prose: 'Near prose.' });
const SOON = wireEntry({ id: 'soon', title: 'Within thirty', startDate: '2026-12-03', endDate: '2026-12-03', prose: 'Soon prose.' });
const LATER = wireEntry({ id: 'later', title: 'Later entry', startDate: '2026-12-23', endDate: '2026-12-23', prose: 'Later prose.' });
const FAR = wireEntry({ id: 'far', title: 'Far entry', startDate: '2027-02-10', endDate: '2027-02-10', prose: 'Far prose.' });
const COUNTS = { fixed: 4, forecast: 0, byFamily: { 'night-sky': 4 } };
const IDS = ['near', 'soon', 'later', 'far'];

const pane = (props = {}) => (
  <FurtherAhead
    id="window-first-panel-coming-up"
    headingId="further-ahead-h"
    status="ready"
    events={{ entries: [NEAR, SOON, LATER, FAR], counts: COUNTS }}
    todayStr={TODAY}
    onRetry={vi.fn()}
    onGoToPlan={vi.fn()}
    onShowOnMap={vi.fn()}
    {...props}
  />
);
const renderPane = (props = {}) => render(pane(props));

const entryEl = (id) => document.querySelector(`[data-entry-id="${id}"]`);
const rowOf = (id) => entryEl(id).querySelector('[data-testid="coming-up-row"]');

beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });
afterEach(() => { sessionStorage.clear(); vi.restoreAllMocks(); });

describe('Further ahead rows — the default open state', () => {
  it('starts every row closed, near or far, including one tagged "In next 4 days"', () => {
    const run = wireEntry({
      id: 'run', title: 'Long run', startDate: '2026-10-01', endDate: '2027-03-01', prose: 'Run prose.',
    });
    renderPane({ events: { entries: [NEAR, SOON, LATER, FAR, run], counts: COUNTS } });
    for (const id of [...IDS, 'run']) {
      expect(entryEl(id)).toHaveAttribute('data-open', 'false');
      expect(rowOf(id)).toHaveAttribute('aria-expanded', 'false');
    }
    expect(entryEl('run')).toHaveTextContent('In next 4 days');
  });

  it('starts only a watched row open, and marks it', () => {
    render(withFavourites(pane(), { dates: ['meteor:2026-12-23'] }));
    expect(entryEl('later')).toHaveAttribute('data-open', 'true');
    expect(entryEl('later')).toHaveAttribute('data-watched', 'true');
    expect(entryEl('later')).toHaveTextContent('Later prose.');
    for (const id of ['near', 'soon', 'far']) {
      expect(entryEl(id)).toHaveAttribute('data-open', 'false');
      expect(entryEl(id)).not.toHaveAttribute('data-watched');
    }
  });

  it('shows only the one line of a closed row: date, title, tags and metric, nothing from the panel', () => {
    renderPane({ events: { entries: [{ ...FAR, metric: '~40/hr' }], counts: COUNTS } });
    const closed = entryEl('far');
    expect(closed).toHaveTextContent('Wed 10 Feb');
    expect(closed).toHaveTextContent('Far entry');
    expect(closed).toHaveTextContent('~40/hr');
    expect(closed).not.toHaveTextContent('Far prose.');
    expect(closed.querySelector('[data-testid="coming-up-action"]')).toBeNull();
    expect(closed.querySelector('[data-testid="coming-up-countdown"]')).toBeNull();
    expect(closed.querySelector('[data-testid="coming-up-watch"]')).toBeNull();
    expect(closed.querySelector('[data-testid="coming-up-panel"]')).toHaveAttribute('hidden');
  });

  it('draws no Watching group, no Open all and no per-row toggle button', () => {
    render(withFavourites(pane(), { dates: ['meteor:2026-12-23'] }));
    expect(screen.queryByTestId('further-ahead-watching')).toBeNull();
    expect(screen.queryByTestId('watching-list')).toBeNull();
    expect(screen.queryByTestId('coming-up-toggle-all')).toBeNull();
    expect(screen.queryByTestId('coming-up-toggle')).toBeNull();
  });
});

describe('Further ahead rows — the row is the button', () => {
  it('is one button whose aria-expanded carries the state and whose name is its own words', () => {
    renderPane();
    const row = rowOf('far');
    expect(row.tagName).toBe('BUTTON');
    expect(row).toHaveAttribute('aria-expanded', 'false');
    expect(row).not.toHaveAttribute('aria-label');
    expect(row).toHaveAccessibleName(/Wed 10 Feb,\s*Far entry/);
    expect(row.getAttribute('aria-controls')).toBe(entryEl('far').querySelector('[data-testid="coming-up-panel"]').id);
    expect(row.querySelector('.wf-chev')).not.toBeNull();
  });

  it('opens a closed row and closes an open one, and the panel appears and goes', () => {
    renderPane();
    fireEvent.click(rowOf('far'));
    expect(entryEl('far')).toHaveAttribute('data-open', 'true');
    expect(rowOf('far')).toHaveAttribute('aria-expanded', 'true');
    expect(entryEl('far')).toHaveTextContent('Far prose.');
    expect(entryEl('far').querySelector('[data-testid="coming-up-panel"]')).not.toHaveAttribute('hidden');
    fireEvent.click(rowOf('far'));
    expect(entryEl('far')).toHaveAttribute('data-open', 'false');
    expect(entryEl('far')).not.toHaveTextContent('Far prose.');
  });

  it('closes a watched row the reader presses, and remembers it', () => {
    render(withFavourites(pane(), { dates: ['meteor:2026-12-23'] }));
    fireEvent.click(rowOf('later'));
    expect(entryEl('later')).toHaveAttribute('data-open', 'false');
    expect(JSON.parse(sessionStorage.getItem(COMING_UP_OPEN_KEY))).toMatchObject({ later: false });
  });

  it('keeps the choice for the session in sessionStorage, keyed by entry id', () => {
    const { unmount } = renderPane();
    fireEvent.click(rowOf('far'));
    fireEvent.click(rowOf('near'));
    fireEvent.click(rowOf('near'));
    expect(JSON.parse(sessionStorage.getItem(COMING_UP_OPEN_KEY))).toMatchObject({ far: true, near: false });
    unmount();
    renderPane();
    expect(entryEl('far')).toHaveAttribute('data-open', 'true');
    expect(entryEl('near')).toHaveAttribute('data-open', 'false');
    expect(entryEl('later')).toHaveAttribute('data-open', 'false');
  });

  it('works when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    renderPane();
    fireEvent.click(rowOf('far'));
    expect(entryEl('far')).toHaveAttribute('data-open', 'true');
  });

  it('ignores a stored value that is not an object', () => {
    sessionStorage.setItem(COMING_UP_OPEN_KEY, JSON.stringify(['far']));
    renderPane();
    expect(entryEl('far')).toHaveAttribute('data-open', 'false');
  });
});

describe('Further ahead rows — what a closed row carries', () => {
  it('shows the NEW and superlative tags and the metric on the line', () => {
    const fresh = wireEntry({
      id: 'fresh', title: 'Fresh entry', startDate: '2026-11-20', endDate: '2026-11-20', superlative: 'Biggest until 2030',
      metric: '12 m', bits: 9, enteredWindow: '2026-11-02',
    });
    renderPane({
      events: { entries: [fresh], counts: COUNTS, bands: { list: 2, announce: 6, interrupt: 11 } },
      comingUpLastSeenDate: '2026-11-01',
    });
    const row = rowOf('fresh');
    expect(within(row).getByTestId('coming-up-new-flag')).toBeInTheDocument();
    expect(within(row).getByTestId('coming-up-superlative')).toHaveTextContent('Biggest until 2030');
    expect(within(row).getByTestId('coming-up-metric')).toHaveTextContent('12 m');
  });

  it('shows a Pro mark on a closed row whose Lite tide rows are withheld, and none otherwise', () => {
    const tide = wireEntry({
      id: 'tide', type: 'spring-tide', family: 'coastal', title: 'Spring tide run', startDate: '2026-11-20',
      endDate: '2026-11-21', lightRowsWithheld: true,
      action: { label: 'Show coastal spots for 20 Nov', kind: 'coastal-spots', date: '2026-11-20' },
    });
    renderPane({ events: { entries: [tide, FAR], counts: COUNTS } });
    expect(entryEl('tide')).toHaveAttribute('data-open', 'false');
    expect(within(rowOf('tide')).getByTestId('coming-up-pro-mark')).toHaveTextContent('Pro');
    expect(within(rowOf('far')).queryByTestId('coming-up-pro-mark')).toBeNull();
  });

  it('draws a range date with a spoken "to" for the dash', () => {
    const run = wireEntry({ id: 'run2', title: 'Short run', startDate: '2026-11-23', endDate: '2026-11-25' });
    renderPane({ events: { entries: [run], counts: COUNTS } });
    const date = within(rowOf('run2')).getByTestId('coming-up-date');
    expect(date.querySelector('[aria-hidden="true"]')).toHaveTextContent('–');
    expect(date).toHaveTextContent('23');
    expect(date).toHaveTextContent('25 Nov');
    expect(date.querySelector('.sr-only')).toHaveTextContent('to');
  });
});
