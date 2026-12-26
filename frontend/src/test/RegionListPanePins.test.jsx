/**
 * Pins the Regions list pane as it was before the group-header merge and the paged grid were moved out of the
 * component: where the "Off" header sits on every page, what survives it, and where focus goes.
 */
import { useState } from 'react';
import PropTypes from 'prop-types';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RegionListPane from '../components/regions/RegionListPane.jsx';
import { headerText, optionLabels, rowIds } from './dataPaneHelpers.js';

const region = (id, enabled, extra = {}) => ({
  id, name: `R${String(id).padStart(2, '0')}`, enabled, createdAt: '2026-01-15T10:00:00', subRegionCount: 0,
  locationCount: 0, ...extra,
});
const many = (from, to, enabled) => Array.from({ length: to - from + 1 }, (_, i) => region(from + i, enabled));

/** The pane with its Off group state held above it, as RegionManagementView holds it. */
function Harness({ regions, startOpen = false, onSelect = () => {}, onAdd = () => {}, notice, selectedId = null }) {
  const [offOpen, setOffOpen] = useState(startOpen);
  return (
    <RegionListPane
      regions={regions}
      selectedId={selectedId}
      offOpen={offOpen}
      onToggleOff={() => setOffOpen((o) => !o)}
      onSelect={onSelect}
      onAdd={onAdd}
      notice={notice}
    />
  );
}

Harness.propTypes = {
  regions: PropTypes.arrayOf(PropTypes.object).isRequired,
  startOpen: PropTypes.bool,
  onSelect: PropTypes.func,
  onAdd: PropTypes.func,
  notice: PropTypes.string,
  selectedId: PropTypes.number,
};

/** The grid's rows and group header, in document order. */
const drawn = () => [...screen.getByTestId('regions').children].slice(1).map((c) => c.dataset.testid.replace('regions-', ''));
const header = () => screen.getByTestId('regions-group-off');

describe('the Regions list pane', () => {
  it('draws the counts, the notice, the column words and the on and off words', () => {
    const onAdd = vi.fn();
    render(<Harness regions={[region(1, true, { subRegionCount: 2, locationCount: 1 }), region(2, false)]} notice="Partly loaded" onAdd={onAdd} startOpen />);
    expect(screen.getByTestId('region-total').textContent).toBe('1 on · 1 off');
    expect(screen.getByTestId('region-notice')).toHaveAttribute('role', 'status');
    expect(screen.getByTestId('region-notice').textContent).toBe('Partly loaded');
    expect(headerText('regions')).toBe('Region ↑Sub-regionsLocationsCreatedStatus');
    expect(screen.getByTestId('region-status-1').textContent).toBe('Enabled');
    expect(screen.getByTestId('region-status-2').textContent).toBe('Disabled');
    expect(screen.getByTestId('regions-cell-card-status-1').textContent).toBe('On');
    expect(screen.getByTestId('regions-cell-card-status-2').textContent).toBe('Off');
    expect(screen.getByTestId('regions-cell-card-summary-1').textContent).toBe('2 sub-regions · 1 location');
    expect(screen.getByTestId('regions-row-2').className).toContain('text-ink-3');
    expect(screen.getByTestId('regions-row-1').className).not.toContain('text-ink-3');
    expect(optionLabels('region-sort-chip')).toEqual([
      'Region ↑', 'Region ↓', 'Sub-regions ↑', 'Sub-regions ↓', 'Locations ↑', 'Locations ↓', 'Created ↑', 'Created ↓',
    ]);
    fireEvent.click(screen.getByTestId('add-region-btn'));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('draws the empty state alone, and no notice when there is none', () => {
    render(<Harness regions={[]} />);
    expect(screen.getByTestId('region-empty').textContent).toBe('No regions configured. Add one to get started.');
    expect(screen.getByTestId('region-total').textContent).toBe('0 on · 0 off');
    expect(screen.queryByTestId('regions')).toBeNull();
    expect(screen.queryByTestId('region-sort-chip')).toBeNull();
    expect(screen.queryByTestId('region-notice')).toBeNull();
  });

  it('draws no header when nothing is off', () => {
    render(<Harness regions={many(1, 3, true)} />);
    expect(screen.queryByTestId('regions-group-off')).toBeNull();
    expect(drawn()).toEqual(['row-1', 'row-2', 'row-3']);
  });

  it('closes the list with the header when collapsed, and opens it before the off rows', () => {
    render(<Harness regions={[region(1, true), region(2, false), region(3, true)]} />);
    expect(drawn()).toEqual(['row-1', 'row-3', 'group-off']);
    expect(header().textContent).toBe('Off · 1');
    expect(header()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(header());
    expect(drawn()).toEqual(['row-1', 'row-3', 'group-off', 'row-2']);
    expect(header()).toHaveAttribute('aria-expanded', 'true');
  });

  it('draws the collapsed header on the last page only', () => {
    render(<Harness regions={[...many(1, 12, true), region(20, false)]} />);
    expect(screen.queryByTestId('regions-group-off')).toBeNull();
    fireEvent.click(screen.getByTestId('pagination-next'));
    expect(drawn()).toEqual(['row-11', 'row-12', 'group-off']);
  });

  it('counts the off rows in the pages only while open, and keeps the page when the group opens', () => {
    render(<Harness regions={[...many(1, 12, true), ...many(20, 29, false)]} />);
    expect(screen.getByTestId('pagination-summary').textContent).toBe('1–10 of 12');
    fireEvent.click(screen.getByTestId('pagination-next'));
    fireEvent.click(header());
    expect(screen.getByTestId('pagination-summary').textContent).toBe('11–20 of 22');
    expect(drawn()).toEqual(['row-11', 'row-12', 'group-off', ...many(20, 27, false).map((r) => `row-${r.id}`)]);
  });

  it('draws no header on a page wholly of on rows while the group is open, and the header heads a page of off rows', () => {
    render(<Harness regions={[...many(1, 12, true), ...many(20, 29, false)]} startOpen />);
    expect(screen.queryByTestId('regions-group-off')).toBeNull();
    fireEvent.click(screen.getByTestId('pagination-last'));
    expect(drawn()).toEqual(['group-off', 'row-28', 'row-29']);
  });

  it('returns focus to the header after opening or closing from the keyboard', async () => {
    const user = userEvent.setup();
    render(<Harness regions={[region(1, true), region(2, false)]} />);
    header().focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(header());
    await user.keyboard(' ');
    expect(header()).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(header());
  });

  it('does not take focus when the group opens from outside, and takes it for a mouse press', () => {
    const regions = [region(1, true), region(2, false)];
    const { rerender } = render(<RegionListPane regions={regions} selectedId={null} offOpen={false} onToggleOff={() => {}} onSelect={() => {}} onAdd={() => {}} />);
    rerender(<RegionListPane regions={regions} selectedId={null} offOpen onToggleOff={() => {}} onSelect={() => {}} onAdd={() => {}} />);
    expect(document.activeElement).toBe(document.body);
  });

  it('holds the sort across on and off rows, from the header buttons and the sort chip', () => {
    render(<Harness regions={[region(1, true), region(2, true), region(3, false), region(4, false)]} startOpen />);
    fireEvent.click(screen.getByTestId('regions-sort-name'));
    expect(rowIds('regions').filter((id) => id !== 'off')).toEqual(['2', '1', '4', '3']);
    fireEvent.change(screen.getByTestId('region-sort-chip'), { target: { value: 'name:asc' } });
    expect(rowIds('regions')).toEqual(['1', '2', '3', '4']);
  });

  it('hands the row object to onSelect and marks the selected row', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const rows = [region(1, true), region(2, true)];
    render(<Harness regions={rows} onSelect={onSelect} selectedId={2} />);
    expect(screen.getByTestId('regions-row-2')).toHaveAttribute('aria-current', 'true');
    screen.getByTestId('regions-row-1').focus();
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith(rows[0]);
  });

  it('goes straight to page one with First from the third page', () => {
    render(<Harness regions={many(1, 25, true)} />);
    fireEvent.click(screen.getByTestId('pagination-last'));
    expect(screen.getByTestId('pagination-indicator')).toHaveTextContent('Page 3 of 3');
    fireEvent.click(screen.getByTestId('pagination-first'));
    expect(screen.getByTestId('pagination-indicator')).toHaveTextContent('Page 1 of 3');
  });

  it('forgets a press once the group has moved, so a later change from outside leaves focus alone', () => {
    const regions = [region(1, true), region(2, false)];
    const pane = (offOpen) => (
      <RegionListPane regions={regions} selectedId={null} offOpen={offOpen} onToggleOff={() => {}} onSelect={() => {}} onAdd={() => {}} />
    );
    const { rerender } = render(pane(false));
    fireEvent.click(header());
    rerender(pane(true));
    expect(document.activeElement).toBe(header());
    const add = screen.getByTestId('add-region-btn');
    add.focus();
    rerender(pane(false));
    expect(document.activeElement).toBe(add);
  });
});
