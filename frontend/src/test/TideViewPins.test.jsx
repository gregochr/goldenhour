/**
 * Pins the Tides view as it was before its list pane, tools and filters were moved out of it: the effect order, the
 * fetches, what each state draws and which nodes survive it, the range bars and every figure of the panel.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TideManagementView from '../components/TideManagementView.jsx';
import { fetchAllTideStats } from '../api/tideApi.js';
import { fetchLocations } from '../api/forecastApi.js';
import { chipText, optionLabels, rowIds, search } from './dataPaneHelpers.js';
import { deferred } from './locationHookKit.js';

const kit = vi.hoisted(() => () => import('./locationManagementMocks.js'));
vi.mock('../api/forecastApi.js', async () => (await kit()).forecastApiMock());
vi.mock('../api/tideApi.js', async () => (await kit()).tideApiMock());
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn(() => false) }));

const stats = (extra = {}) => ({
  dataPoints: 5000, avgRangeMetres: 2.6, minLowMetres: -1.5, avgLowMetres: -1.2, avgHighMetres: 1.4, maxHighMetres: 1.8,
  p75HighMetres: 1.6, p90HighMetres: 1.72, p95HighMetres: 1.78, springTideThreshold: 1.75, springTideCount: 5,
  springTideFrequency: 0.05, kingTideThreshold: 1.78, kingTideCount: 2, ...extra,
});
const STATS = {
  Alnmouth: stats(),
  'Beadnell Bay': stats({ dataPoints: 1500 }),
  Craster: stats({
    dataPoints: null, avgHighMetres: null, maxHighMetres: null, avgLowMetres: null, minLowMetres: null,
    p75HighMetres: null, p90HighMetres: null, p95HighMetres: null, avgRangeMetres: null, springTideFrequency: null,
    springTideThreshold: null, kingTideThreshold: null, springTideCount: null, kingTideCount: null,
  }),
  'Dunstanburgh Orphan': stats(),
};
const place = (id, name, extra = {}) => ({ id, name, enabled: true, region: { name: 'North' }, tideType: ['HIGH'], ...extra });
const PLACES = [place(1, 'Alnmouth', { subRegionName: 'Alnwick' }), place(2, 'Beadnell Bay'), place(3, 'Craster', { region: { name: 'Lakes' }, enabled: false })];

const bare = () => expect(window.location.hash).toBe('#manage/tides');
const hashTo = (hash) => {
  window.location.hash = hash;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
const click = (testId) => act(async () => { fireEvent.click(screen.getByTestId(testId)); });
const word = (testId) => screen.getByTestId(testId).textContent;
const pane = () => screen.getByTestId('tides-list-pane');

async function renderLoaded() {
  render(<TideManagementView />);
  await screen.findByTestId('tides-list-pane');
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
  fetchAllTideStats.mockResolvedValue(STATS);
  fetchLocations.mockResolvedValue(PLACES);
});

describe('the Tides view', () => {
  it('asks for the statistics then the locations once each, with no arguments, whatever is pressed after', async () => {
    const order = [];
    fetchAllTideStats.mockImplementation(() => { order.push('stats'); return Promise.resolve(STATS); });
    fetchLocations.mockImplementation(() => { order.push('locations'); return Promise.resolve(PLACES); });
    await renderLoaded();
    await click('tides-row-1');
    search('tides-search', 'a');
    await click('tides-row-2');
    expect(order).toEqual(['stats', 'locations']);
    expect(fetchAllTideStats.mock.calls).toEqual([[]]);
    expect(fetchLocations.mock.calls).toEqual([[]]);
  });

  it('draws only the loading line until both answers, and ignores an answer after it has gone', async () => {
    const statsAnswer = deferred();
    const placesAnswer = deferred();
    fetchAllTideStats.mockReturnValue(statsAnswer.promise);
    fetchLocations.mockReturnValue(placesAnswer.promise);
    const errors = vi.spyOn(console, 'error');
    const { container, unmount } = render(<TideManagementView />);
    expect(container.innerHTML).toBe('<p class="text-sm text-ink-3 animate-pulse">Loading tide statistics...</p>');
    await act(async () => { statsAnswer.resolve(STATS); });
    expect(screen.queryByTestId('tides-list-pane')).toBeNull();
    unmount();
    await act(async () => { placesAnswer.resolve(PLACES); });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it('draws the failure as an alert, with no list and no Retry, and leaves the address alone', async () => {
    fetchAllTideStats.mockRejectedValue(new Error('down'));
    window.history.replaceState(null, '', '/#manage/tides/99');
    const { container } = render(<TideManagementView />);
    await screen.findByRole('alert');
    expect(container.innerHTML).toBe('<p class="p-4 text-xs text-danger" role="alert" data-testid="tides-error">Failed to load tide statistics.</p>');
    expect(window.location.hash).toBe('#manage/tides/99');
  });

  it('draws the header, chips, key and region select in order, with every word', async () => {
    await renderLoaded();
    expect(pane().firstChild.textContent).toBe('Tides4 coastal locations · heights in metres');
    expect([chipText('tides-chip-all'), chipText('tides-chip-thin')]).toEqual(['All4', 'Thin data1']);
    expect(screen.getByRole('group', { name: 'Data' })).toContainElement(screen.getByTestId('tides-chip-thin'));
    expect(screen.getByRole('combobox', { name: 'Region' })).toBe(screen.getByTestId('tides-region'));
    expect(optionLabels('tides-region')).toEqual(['All regions', 'Lakes', 'North']);
    expect(screen.getByTestId('tides-search')).toHaveAttribute('placeholder', 'Search location or sub-region');
    expect(optionLabels('tides-sort-chip')).toEqual([
      'Location ↑', 'Location ↓', 'Avg range ↑', 'Avg range ↓', 'P95 high ↑', 'P95 high ↓', 'Spring ↑', 'Spring ↓',
      'Readings ↑', 'Readings ↓',
    ]);
    expect([...screen.getByTestId('tides-key').children].map((c) => c.textContent))
      .toEqual(['Lowest low to highest high', 'Average low to average high', 'P95 high']);
    expect(screen.getByTestId('tides-key').querySelectorAll('span[aria-hidden="true"]')).toHaveLength(3);
    expect([...pane().children]).toHaveLength(4);
  });

  it('counts thin and missing data, reads a row aloud and draws the card status', async () => {
    await renderLoaded();
    expect(screen.getByTestId('tides-row-2')).toHaveAccessibleName('Beadnell Bay, average range 2.60 m, P95 high 1.78 m, spring 5.0%, 1,500 readings, thin data');
    expect(screen.getByTestId('tides-row-3')).toHaveAccessibleName('Craster, average range —, P95 high —, spring —');
    expect(word('tides-cell-card-status-1')).toBe('2.60 m');
    expect(word('tides-cell-card-status-3')).toBe('—');
    expect(screen.getByTestId('tides-row-stats:Dunstanburgh Orphan')).not.toHaveAttribute('role');
    expect(screen.getByTestId('tides-row-1')).toHaveAttribute('role', 'button');
    expect(screen.getByTestId('tides-row-3').className).not.toContain('text-ink-3');
  });

  it('draws one-height, equal-height and empty range bars, on the rows and in the panel', async () => {
    fetchAllTideStats.mockResolvedValue({
      Alnmouth: stats({ minLowMetres: null, avgLowMetres: null, avgHighMetres: null, maxHighMetres: null }),
      'Beadnell Bay': stats({ minLowMetres: 1, maxHighMetres: 1, avgLowMetres: 0.5, avgHighMetres: 0.5 }),
      Craster: stats({ minLowMetres: null, avgLowMetres: null, avgHighMetres: null, maxHighMetres: null, p95HighMetres: null }),
    });
    await renderLoaded();
    expect(screen.queryByTestId('tide-bar-1-full')).toBeNull();
    expect(screen.getByTestId('tide-bar-1-p95')).toBeInTheDocument();
    expect(screen.queryByTestId('tide-bar-2-full')).toBeNull();
    expect(screen.queryByTestId('tide-bar-2-avg')).toBeNull();
    expect(screen.getByTestId('tide-bar-3')).toHaveAttribute('aria-label', 'Tide range: no data');
    await click('tides-row-2');
    expect(screen.getByTestId('tide-panel-bar')).toHaveAttribute('aria-label',
      'Tide range: lowest low 1.00 m to highest high 1.00 m; average low 0.50 m to average high 0.50 m; P95 high 1.78 m');
    expect(word('tide-panel-bar-labels')).toBe('+1.00 m0+1.00 m');
    await click('tides-row-3');
    expect(word('tide-panel-bar-labels')).toBe('—0—');
    expect(screen.getByTestId('tide-panel-bar').className).toContain('h-[30px]');
  });

  it('draws every figure of the panel, and a dash for each missing one', async () => {
    await renderLoaded();
    await click('tides-row-1');
    expect(screen.getByTestId('tide-panel-shell-subtitle').textContent).toBe('Alnwick · 5,000 readings');
    expect(screen.getByTestId('tide-panel-shell-body').textContent).toBe(
      'Range−1.50 m0+1.80 mHighest high1.80 mAverage high1.40 mAverage range2.60 mLowest low-1.50 mAverage low-1.20 mReadings5,000'
      + 'High-tide percentilesP751.60 mP901.72 mP95 · king1.78 m'
      + 'Spring and king tidesSpringabove 1.75 m · 5.0% of highs · 5Kingabove 1.78 m · 2 highs'
      + 'Spring is more than 125% of the average high. King is above P95.'
      + 'LocationTides worth shootingHighStatusActiveOpen in Locations',
    );
    expect(screen.getByTestId('tide-panel-p95').className).toContain('text-topic-marker');
    expect(screen.getByTestId('tide-panel-p90').className).toContain('text-ink');
    expect(screen.getByTestId('tide-panel-readings').className).not.toContain('text-caution');
    expect(screen.queryByTestId('tide-thin-warning')).toBeNull();
    await click('tides-row-3');
    expect(screen.queryByTestId('tide-panel-shell-subtitle')).toBeNull();
    expect(screen.getByTestId('tide-panel-shell-body').textContent).toBe(
      'Range—0—Highest high—Average high—Average range—Lowest low—Average low—Readings—'
      + 'High-tide percentilesP75—P90—P95 · king—'
      + 'Spring and king tidesSpring—King—Spring is more than 125% of the average high. King is above P95.'
      + 'LocationTides worth shootingHighStatusDisabledOpen in Locations',
    );
  });

  it('warns on a thin location, with the neighbours median only when there are three', async () => {
    fetchAllTideStats.mockResolvedValue({ 'Beadnell Bay': stats({ dataPoints: 1500 }), Alnmouth: stats() });
    await renderLoaded();
    await click('tides-row-2');
    expect(word('tide-thin-warning')).toBe('Thin data1,500 readings. Percentiles here are less reliable.');
    expect(screen.getByTestId('tide-thin-warning')).toHaveAttribute('role', 'note');
    expect(screen.getByTestId('tide-panel-readings').className).toContain('text-caution');
  });

  it('keeps the All count over every searched row while Thin is on, and marks the open row', async () => {
    await renderLoaded();
    await click('tides-chip-thin');
    expect([chipText('tides-chip-all'), chipText('tides-chip-thin')]).toEqual(['All4', 'Thin data1']);
    await click('tides-row-2');
    expect(screen.getByTestId('tides-row-2')).toHaveAttribute('aria-current', 'true');
  });

  it('keeps the same nodes through a filter that matches nothing, and Clear filters resets all three', async () => {
    await renderLoaded();
    const box = screen.getByTestId('tides').parentElement;
    const input = screen.getByTestId('tides-search');
    input.focus();
    search('tides-search', 'zzz');
    const none = screen.getByTestId('tides-no-match');
    expect(none).toBe(box);
    expect([...none.children].map((c) => c.textContent)).toEqual(['No locations match.', 'Clear filters']);
    expect(screen.getByTestId('tides-search')).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(chipText('tides-chip-all')).toBe('All0');
    fireEvent.click(screen.getByTestId('tides-clear-filters'));
    expect(screen.getByTestId('tides').parentElement).toBe(box);
    expect(box.className).toBe('');
    fireEvent.change(screen.getByTestId('tides-region'), { target: { value: 'Lakes' } });
    fireEvent.click(screen.getByTestId('tides-chip-thin'));
    fireEvent.click(screen.getByTestId('tides-clear-filters'));
    expect(screen.getByTestId('tides-region')).toHaveValue('ALL');
    expect(rowIds('tides')).toEqual(['1', '2', '3', 'stats:Dunstanburgh Orphan']);
  });

  it('matches a search ignoring case and surrounding space', async () => {
    await renderLoaded();
    search('tides-search', '  ALNW ');
    expect(rowIds('tides')).toEqual(['1']);
  });

  it('closes the panel when a region or search filter removes the open row, not when it stays, focus unmoved', async () => {
    await renderLoaded();
    await click('tides-row-1');
    const input = screen.getByTestId('tides-search');
    input.focus();
    await act(async () => { search('tides-search', 'aln'); });
    expect(screen.getByTestId('tide-panel-shell')).toBeInTheDocument();
    await act(async () => { fireEvent.change(screen.getByTestId('tides-region'), { target: { value: 'Lakes' } }); });
    expect(screen.queryByTestId('tide-panel-shell')).toBeNull();
    bare();
    expect(document.activeElement).toBe(input);
  });

  it('keeps the sort, search and region across opening, switching and closing a panel', async () => {
    await renderLoaded();
    fireEvent.click(screen.getByTestId('tides-sort-name'));
    search('tides-search', 'a');
    await click('tides-row-1');
    await click('tides-row-2');
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }); });
    expect(rowIds('tides')).toEqual(['stats:Dunstanburgh Orphan', '3', '2', '1']);
    expect(screen.getByTestId('tides-search')).toHaveValue('a');
    expect(document.activeElement).toBe(screen.getByTestId('tides-row-2'));
  });

  it('keeps the page a row was opened from, and returns to page one when a filter changes the count', async () => {
    fetchAllTideStats.mockResolvedValue(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`B${String(i + 1).padStart(2, '0')}`, stats()])));
    fetchLocations.mockResolvedValue(Array.from({ length: 12 }, (_, i) => place(i + 1, `B${String(i + 1).padStart(2, '0')}`)));
    await renderLoaded();
    fireEvent.click(screen.getByTestId('pagination-next'));
    await click('tides-row-11');
    expect(rowIds('tides')).toEqual(['11', '12']);
    await act(async () => { search('tides-search', 'B1'); });
    expect(rowIds('tides')).toEqual(['10', '11', '12']);
  });

  it('focuses the panel title from the keyboard and returns focus to the row on Escape', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    screen.getByTestId('tides-row-1').focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByTestId('tide-panel-shell-title'));
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(screen.getByTestId('tides-row-1'));
  });

  it('leaves a malformed address alone and replaces an unknown one, on load and later', async () => {
    window.history.replaceState(null, '', '/#manage/tides/abc');
    await renderLoaded();
    expect(window.location.hash).toBe('#manage/tides/abc');
    await act(async () => { hashTo('#manage/tides/999'); });
    bare();
    expect(screen.queryByTestId('tide-panel-shell')).toBeNull();
  });

  it('runs the filter effect before the unknown-id effect when a new address and a filter arrive in one commit', async () => {
    await renderLoaded();
    await click('tides-row-1');
    const before = window.history.length;
    await act(async () => {
      hashTo('#manage/tides/999');
      search('tides-search', 'zzz');
    });
    // The pasted address is one entry. The filter's close then writes the bare address as another, and only after that
    // does the unknown-id effect rewrite it in place; the other way round there would be no second entry.
    expect(window.history.length).toBe(before + 2);
    bare();
  });

  it('gives the pager the filtered total, not the list total', async () => {
    const names = Array.from({ length: 14 }, (_, i) => `${i < 12 ? 'Keep' : 'Drop'}${String(i + 1).padStart(2, '0')}`);
    fetchAllTideStats.mockResolvedValue(Object.fromEntries(names.map((name) => [name, stats()])));
    await renderLoaded();
    search('tides-search', 'keep');
    expect(word('pagination-summary')).toBe('1–10 of 12');
  });

  it('keeps a filtered-out row open when the search only gains a trailing space', async () => {
    await renderLoaded();
    search('tides-search', 'aln');
    await act(async () => { hashTo('#manage/tides/2'); });
    await act(async () => { search('tides-search', 'aln '); });
    expect(screen.getByTestId('tide-panel-shell-title')).toHaveTextContent('Beadnell Bay');
    expect(window.location.hash).toBe('#manage/tides/2');
  });

  it.each([
    [{ springTideThreshold: null }, 'Spring—Kingabove 1.78 m · 2 highs'],
    [{ kingTideThreshold: null }, 'Springabove 1.75 m · 5.0% of highs · 5King—'],
  ])('draws the spring and king thresholds each from its own figure (%o)', async (missing, lines) => {
    fetchAllTideStats.mockResolvedValue({ Alnmouth: stats(missing) });
    await renderLoaded();
    await click('tides-row-1');
    expect(word('tide-panel-shell-body')).toContain(lines);
  });
});
