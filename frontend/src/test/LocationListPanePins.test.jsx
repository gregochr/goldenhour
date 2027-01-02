/**
 * Pins the Locations list pane as it was before its tools, grid and empty state were moved into components of their
 * own: what each state draws, which nodes survive a change of state, and what filtering the open row out does.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LocationManagementView from '../components/LocationManagementView.jsx';
import { fetchLocations } from '../api/forecastApi';
import { fetchRegions } from '../api/regionApi';
import { fetchAreas, fetchUncoveredLocations, fetchLocationAliases } from '../api/areaApi';
import { fetchTideStats } from '../api/tideApi';
import { fetchUnroutableLocations } from '../api/driveTimesAdminApi';
import { chipText, headerText, optionLabels, rowIds, search } from './dataPaneHelpers.js';

const kit = vi.hoisted(() => () => import('./locationManagementMocks.js'));
vi.mock('../api/locationNotesApi', async () => (await import('./locationManagementMocks.js')).locationNotesApiMock());
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn(() => false) }));
vi.mock('../api/forecastApi', async () => (await kit()).forecastApiMock());
vi.mock('../api/regionApi', async () => (await kit()).regionApiMock());
vi.mock('../api/areaApi', async () => (await kit()).areaApiMock());
vi.mock('../api/tideApi', async () => (await kit()).tideApiMock());
vi.mock('../api/driveTimesAdminApi', async () => (await kit()).driveTimesAdminApiMock());
vi.mock('../api/seasons', async () => (await import('./locationManagementMocks.js')).seasonsApiMock());

const regionOf = (id, name) => ({ id, name, enabled: true });
const [NORTH, LAKES] = [regionOf(1, 'Northumberland'), regionOf(2, 'Lake District')];
const BASE = { enabled: true, solarEventType: ['SUNRISE', 'SUNSET'], tideType: [], consecutiveFailures: 0 };
const loc = (id, name, extra) => ({ ...BASE, id, name, lat: 55, lon: -1.5, locationType: ['LANDSCAPE'], region: NORTH, ...extra });
const ALL = [
  loc(1, 'Alnmouth', { locationType: ['SEASCAPE'], tideType: ['HIGH'], subRegionName: 'Alnwick Coast', bortleClass: 3 }),
  loc(2, 'Aira Force', { locationType: ['WATERFALL'], region: LAKES, subRegionName: 'Ullswater' }),
  loc(3, 'Amble', { consecutiveFailures: 2, lastFailureAt: '2026-10-02T03:00:00' }),
  loc(4, 'Blackhall Rocks', { enabled: false, consecutiveFailures: 3, disabledReason: 'Failed runs' }),
];

const pressed = (testId) => screen.getByTestId(testId).getAttribute('aria-pressed');
const pane = () => screen.getByTestId('locations-list-pane');
const bareHash = () => expect(window.location.hash).toBe('#manage/locations');

async function renderLoaded() {
  render(<LocationManagementView onLocationsChanged={() => {}} />);
  await screen.findByTestId('locations-list-pane');
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
  const reads = [
    [fetchLocations, ALL], [fetchRegions, [NORTH, LAKES]], [fetchAreas, []], [fetchUncoveredLocations, []],
    [fetchLocationAliases, {}], [fetchTideStats, null], [fetchUnroutableLocations, []],
  ];
  reads.forEach(([read, value]) => read.mockResolvedValue(value));
});

describe('the Locations list pane', () => {
  it('draws the header, the alert, the tools and the grid in that order, with their words', async () => {
    await renderLoaded();
    expect([...pane().children].map((c) => c.getAttribute('data-testid') ?? c.className.split(' ')[0]))
      .toEqual(['flex', 'locations-attention-alert', 'flex', '']);
    expect(screen.getByTestId('locations-total').textContent).toBe('4');
    expect(screen.getByTestId('add-location-btn').textContent).toBe('Add location');
    expect(screen.getByTestId('locations-attention-count').textContent).toBe('2 locations need attention.');
    expect(screen.getByTestId('locations-attention-failing').textContent).toBe('Amble');
    expect(screen.getByTestId('locations-attention-turned-off').textContent).toBe('Blackhall Rocks');
    expect(screen.getByTestId('locations-search')).toHaveAttribute('placeholder', 'Search name or sub-region');
    expect(headerText('locations')).toBe('Location ↑TypeLightTidesBortleStatus');
    expect(['all', 'LANDSCAPE', 'SEASCAPE', 'WATERFALL', 'attention', 'disabled'].map((k) => chipText(`locations-chip-${k}`)))
      .toEqual(['All4', 'Landscape2', 'Seascape1', 'Waterfall1', 'Needs attention2', 'Disabled1']);
    expect(screen.getByRole('group', { name: 'Type' })).toContainElement(screen.getByTestId('locations-chip-all'));
    expect(screen.getByRole('group', { name: 'Status' })).toContainElement(screen.getByTestId('locations-chip-attention'));
    expect(screen.getByRole('combobox', { name: 'Filter by region' })).toBe(screen.getByTestId('locations-region'));
    expect(optionLabels('locations-region')).toEqual(['All regions', 'Lake District', 'Northumberland']);
    expect(optionLabels('locations-sort-chip')).toEqual([
      'Location ↑', 'Location ↓', 'Type ↑', 'Type ↓', 'Bortle ↑', 'Bortle ↓', 'Status ↑', 'Status ↓',
    ]);
  });

  it('puts an off place in the quiet ink, and the card line carries its summary', async () => {
    await renderLoaded();
    expect(screen.getByTestId('locations-row-4').className).toContain('text-ink-3');
    expect(screen.getByTestId('locations-row-1').className).not.toContain('text-ink-3');
    expect(screen.getByTestId('locations-cell-card-summary-1').textContent).toBe('Seascape · Tides H · Bortle 3');
    expect(screen.getByTestId('locations-cell-card-summary-1').className).toContain('hidden @max-[540px]:block');
    expect(screen.getByTestId('locations-cell-light-1').className).toContain('@max-[820px]:hidden');
    expect(screen.getByTestId('locations-row-1')).toHaveAccessibleName('Alnmouth, Alnwick Coast, Seascape, Active');
  });

  it('draws a drive-point flag under a flagged place only', async () => {
    fetchUnroutableLocations.mockResolvedValue([{ locationId: 2, name: 'Aira Force', reason: 'NO_ROUTE' }]);
    await renderLoaded();
    expect(await screen.findByTestId('location-drive-flag-2')).toHaveTextContent(/drive point/i);
    expect(screen.queryByTestId('location-drive-flag-1')).toBeNull();
  });

  it('draws the empty state with Add location but no tools, grid or alert', async () => {
    fetchLocations.mockResolvedValue([]);
    await renderLoaded();
    expect(screen.getByTestId('locations-empty').textContent).toBe('No locations configured. Add one to get started.');
    expect(screen.getByTestId('locations-total').textContent).toBe('0');
    expect(screen.queryByTestId('locations-search')).toBeNull();
    expect(screen.queryByTestId('locations')).toBeNull();
    expect(screen.getByTestId('add-location-btn')).toBeInTheDocument();
  });

  it('hides the region select, and its divider, when there are no regions', async () => {
    fetchRegions.mockResolvedValue([]);
    await renderLoaded();
    expect(screen.queryByTestId('locations-region')).toBeNull();
    expect(pane().querySelectorAll('span.w-px')).toHaveLength(1);
  });

  it('draws a no-match state whose box is the one the grid sat in, and keeps the tools and the search box', async () => {
    await renderLoaded();
    const box = screen.getByTestId('locations').parentElement;
    const input = screen.getByTestId('locations-search');
    input.focus();
    search('locations-search', 'zzz');
    const none = screen.getByTestId('locations-no-match');
    expect(none).toBe(box);
    expect(none.className).toBe('flex flex-col items-center gap-2 py-8 text-center');
    expect([...none.children].map((c) => c.textContent)).toEqual(['No locations match.', 'Clear filters']);
    expect(document.activeElement).toBe(input);
    fireEvent.click(screen.getByTestId('locations-clear-filters'));
    expect(screen.getByTestId('locations').parentElement).toBe(box);
    expect(screen.getByTestId('locations-search')).toBe(input);
    expect(box.getAttribute('data-testid')).toBeNull();
    expect(box.className).toBe('');
    expect(rowIds('locations')).toEqual(['2', '1', '3', '4']);
  });

  it('presses each chip on and off, and Show them sets Needs attention', async () => {
    await renderLoaded();
    fireEvent.click(screen.getByTestId('locations-chip-SEASCAPE'));
    expect(pressed('locations-chip-SEASCAPE')).toBe('true');
    expect(rowIds('locations')).toEqual(['1']);
    fireEvent.click(screen.getByTestId('locations-chip-SEASCAPE'));
    expect(pressed('locations-chip-all')).toBe('true');
    fireEvent.click(screen.getByTestId('locations-chip-disabled'));
    expect(rowIds('locations')).toEqual(['4']);
    fireEvent.click(screen.getByTestId('locations-chip-disabled'));
    fireEvent.click(screen.getByTestId('locations-show-attention'));
    expect(pressed('locations-chip-attention')).toBe('true');
    expect(rowIds('locations')).toEqual(['3', '4']);
    fireEvent.change(screen.getByTestId('locations-region'), { target: { value: '2' } });
    expect(screen.getByTestId('locations-no-match')).toBeInTheDocument();
    expect(screen.getByTestId('locations-region').className).toContain('bg-on');
  });

  it('sorts by the header buttons from the keyboard and by the sort chip', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    screen.getByTestId('locations-sort-name').focus();
    await user.keyboard('{Enter}');
    expect(headerText('locations')).toContain('Location ↓');
    expect(rowIds('locations')).toEqual(['4', '3', '1', '2']);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByTestId('locations-sort-type'));
    fireEvent.change(screen.getByTestId('locations-sort-chip'), { target: { value: 'status:desc' } });
    expect(rowIds('locations')[0]).toBe('4');
  });

  it('opens a row with Enter and with Space, and leaves the list as it was', async () => {
    await renderLoaded();
    const row = screen.getByTestId('locations-row-1');
    row.focus();
    await act(async () => { fireEvent.keyDown(row, { key: ' ' }); });
    expect(window.location.hash).toBe('#manage/locations/1');
    expect(screen.getByTestId('locations-row-1')).toBe(row);
    expect(row).toHaveAttribute('aria-current', 'true');
    await act(async () => { fireEvent.keyDown(screen.getByTestId('locations-row-3'), { key: 'Enter' }); });
    expect(window.location.hash).toBe('#manage/locations/3');
  });

  it('closes the panel when a search takes the open row out, leaving focus in the search box', async () => {
    await renderLoaded();
    await act(async () => { fireEvent.click(screen.getByTestId('locations-row-1')); });
    const input = screen.getByTestId('locations-search');
    input.focus();
    await act(async () => { search('locations-search', 'aira'); });
    expect(screen.queryByTestId('location-panel')).toBeNull();
    bareHash();
    expect(document.activeElement).toBe(input);
  });

  it('keeps the panel when a sort moves the row, and the filtered set and sort when the panel closes', async () => {
    await renderLoaded();
    fireEvent.click(screen.getByTestId('locations-chip-LANDSCAPE'));
    await act(async () => { fireEvent.click(screen.getByTestId('locations-row-3')); });
    fireEvent.click(screen.getByTestId('locations-sort-name'));
    expect(screen.getByTestId('location-panel')).toBeInTheDocument();
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }); });
    expect(rowIds('locations')).toEqual(['4', '3']);
    expect(headerText('locations')).toContain('Location ↓');
    expect(pressed('locations-chip-LANDSCAPE')).toBe('true');
  });

  it('leaves the list alone for a malformed address and replaces an unknown one', async () => {
    window.history.replaceState(null, '', '/#manage/locations/abc');
    await renderLoaded();
    expect(screen.queryByTestId('location-panel')).toBeNull();
    expect(window.location.hash).toBe('#manage/locations/abc');
    await act(async () => {
      window.location.hash = '#manage/locations/999';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    bareHash();
  });

  it('shows the load failure with no list and no Retry', async () => {
    fetchLocations.mockRejectedValue(new Error('down'));
    render(<LocationManagementView onLocationsChanged={() => {}} />);
    expect(await screen.findByTestId('locations-load-error')).toHaveTextContent("Couldn't load locations.");
    expect(screen.queryByTestId('locations-list-pane')).toBeNull();
    expect(screen.queryByRole('button', { name: /retry/i })).toBeNull();
  });

  it('pages ten at a time and keeps the sort across pages', async () => {
    fetchLocations.mockResolvedValue(Array.from({ length: 12 }, (_, i) => loc(i + 1, `Place ${String(i + 1).padStart(2, '0')}`, {})));
    await renderLoaded();
    expect(screen.getByTestId('pagination-summary').textContent).toBe('1–10 of 12');
    fireEvent.click(screen.getByTestId('pagination-next'));
    expect(rowIds('locations')).toEqual(['11', '12']);
    fireEvent.click(screen.getByTestId('locations-sort-name'));
    expect(rowIds('locations')).toEqual(['2', '1']);
    fireEvent.click(screen.getByTestId('pagination-size-25'));
    expect(rowIds('locations')).toHaveLength(12);
    expect(screen.queryByTestId('pagination')).toBeNull();
  });

  it('gives the pager the number of matches, not the number of places', async () => {
    const places = Array.from({ length: 25 }, (_, i) => loc(i + 1, `${i < 12 ? 'Keep' : 'Drop'} ${i + 1}`, {}));
    fetchLocations.mockResolvedValue(places);
    await renderLoaded();
    search('locations-search', 'keep');
    expect(screen.getByTestId('pagination-summary')).toHaveTextContent('1–10 of 12');
  });
});
