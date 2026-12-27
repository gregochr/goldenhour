/**
 * Pins the Users list pane as it was before its tools, grid and empty state were moved into components of their own:
 * every chip and its count, what survives a change of state, and what filtering the open reader out does.
 */
import { useState } from 'react';
import PropTypes from 'prop-types';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UserListPane from '../components/users/UserListPane.jsx';
import { chipText, headerText, optionLabels, rowIds, search } from './dataPaneHelpers.js';

const user = (id, extra = {}) => ({
  id, username: `u${String(id).padStart(2, '0')}`, email: `u${id}@example.com`, role: 'LITE_USER', enabled: true,
  createdAt: '2026-10-19T09:00:00', lastActiveAt: '', awaitingVerification: false, subRegions: ['Coast'],
  subRegionStatus: 'OPEN', overLimit: false, ...extra,
});
const PEOPLE = [
  user(1, { subRegionStatus: 'LOCKED', nextChangeOn: '2026-11-14' }),
  user(2, { role: 'PRO_USER', enabled: false }),
  user(3, { role: 'ADMIN', subRegions: [] }),
  user(4, { awaitingVerification: true, enabled: false, subRegions: [], subRegionStatus: 'FIRST_CHOICE' }),
  user(5, { overLimit: true }),
];

/** The pane with the parent's part of it: the open row and the header control. */
function Harness({ users = PEOPLE, selectedId = null, panelOpen = false, onSelectionFiltered = () => {}, onSelect = () => {}, onAdd = () => {} }) {
  const [refreshed, setRefreshed] = useState(users);
  return (
    <UserListPane
      users={refreshed}
      selectedId={selectedId}
      panelOpen={panelOpen}
      onSelect={onSelect}
      onAdd={onAdd}
      onSelectionFiltered={onSelectionFiltered}
      headerActions={<button type="button" data-testid="reload" onClick={() => setRefreshed((list) => list.slice(1))}>Limit</button>}
    />
  );
}

Harness.propTypes = {
  users: PropTypes.arrayOf(PropTypes.object),
  selectedId: PropTypes.number,
  panelOpen: PropTypes.bool,
  onSelectionFiltered: PropTypes.func,
  onSelect: PropTypes.func,
  onAdd: PropTypes.func,
};

const pressed = (testId) => screen.getByTestId(testId).getAttribute('aria-pressed');
const paneProps = (panelOpen) => (
  <UserListPane users={PEOPLE} selectedId={null} panelOpen={panelOpen} onSelect={() => {}} onAdd={() => {}} onSelectionFiltered={() => {}} />
);

describe('the Users list pane', () => {
  it('draws the header with the extra control before Add user, then every chip with its words and count', () => {
    const onAdd = vi.fn();
    render(<Harness onAdd={onAdd} />);
    expect(screen.getByTestId('user-total').textContent).toBe('5');
    expect([...screen.getByTestId('add-user-btn').parentElement.children].map((c) => c.textContent)).toEqual(['Limit', 'Add user']);
    expect(screen.getByTestId('user-search')).toHaveAttribute('placeholder', 'Search username or email');
    expect(['role-ALL', 'role-LITE_USER', 'role-PRO_USER', 'role-ADMIN', 'awaiting', 'disabled', 'noSubRegions', 'locked', 'overLimit']
      .map((k) => chipText(`chip-${k}`))).toEqual([
      'All5', 'Lite3', 'Pro1', 'Admin1', 'Awaiting verification1', 'Disabled1', 'No sub-regions1', 'Locked1', 'Over limit1',
    ]);
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Role', 'Status', 'Sub-regions']);
    expect(headerText('users')).toBe('User ↑RoleSub-regionsStatusLast activeJoined');
    expect(optionLabels('user-sort-chip')).toEqual([
      'User ↑', 'User ↓', 'Role ↑', 'Role ↓', 'Sub-regions ↑', 'Sub-regions ↓', 'Status ↑', 'Status ↓',
      'Last active ↑', 'Last active ↓', 'Joined ↑', 'Joined ↓',
    ]);
    expect(screen.getByTestId('user-tools')).toContainElement(screen.getByTestId('user-search'));
    fireEvent.click(screen.getByTestId('add-user-btn'));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('draws the cells, the badges and the accessible name of a row', () => {
    render(<Harness />);
    expect(screen.getByTestId('user-status-2').textContent).toBe('Disabled');
    expect(screen.getByTestId('user-status-4').textContent).toBe('Awaiting verification');
    expect(screen.getByTestId('users-cell-role-2').textContent).toBe('ProDisabled');
    expect(screen.getByTestId('users-cell-role-1').textContent).toBe('Lite');
    expect(screen.getByTestId('users-row-2').className).toContain('text-ink-3');
    expect(screen.getByTestId('users-row-4').className).not.toContain('text-ink-3');
    expect(screen.getByTestId('users-row-1')).toHaveAccessibleName('u01, Lite, Active, 1 sub-region, locked to 14 Nov, last active Never, joined 19 Oct 2026');
  });

  it('keeps the filters while a panel hides the chips, and returns them as they were', () => {
    const { rerender } = render(paneProps(false));
    fireEvent.click(screen.getByTestId('chip-role-LITE_USER'));
    fireEvent.click(screen.getByTestId('chip-overLimit'));
    const tools = screen.getByTestId('user-tools');
    const input = screen.getByTestId('user-search');
    rerender(paneProps(true));
    expect(screen.queryByTestId('chip-role-ALL')).toBeNull();
    expect(screen.getByTestId('user-tools')).toBe(tools);
    expect(screen.getByTestId('user-search')).toBe(input);
    expect(screen.getByTestId('user-sort-chip')).toBeInTheDocument();
    expect(rowIds('users')).toEqual(['5']);
    rerender(paneProps(false));
    expect(pressed('chip-role-LITE_USER')).toBe('true');
    expect(pressed('chip-overLimit')).toBe('true');
  });

  it('ANDs the chips and the search, and Clear filters resets all of them', () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId('chip-disabled'));
    fireEvent.click(screen.getByTestId('chip-awaiting'));
    const box = screen.getByTestId('user-empty');
    expect([...box.children].map((c) => c.textContent)).toEqual(['No users match.', 'Clear filters']);
    expect(box.className).toBe('flex flex-col items-center gap-2 py-8 text-center');
    fireEvent.click(screen.getByTestId('clear-filters'));
    expect(screen.getByTestId('users').parentElement).toBe(box);
    expect(box.className).toBe('');
    expect(rowIds('users')).toHaveLength(5);
    expect(pressed('chip-disabled')).toBe('false');
    for (const key of ['noSubRegions', 'locked', 'overLimit']) {
      fireEvent.click(screen.getByTestId(`chip-${key}`));
      expect(rowIds('users')).toHaveLength(1);
      fireEvent.click(screen.getByTestId(`chip-${key}`));
    }
  });

  it('counts each filter as a filter for the Clear filters button', () => {
    render(<Harness />);
    const emptyWith = (press) => {
      press();
      search('user-search', 'u01');
      expect(screen.getByTestId('clear-filters')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('clear-filters'));
    };
    emptyWith(() => fireEvent.click(screen.getByTestId('chip-role-ADMIN')));
    emptyWith(() => fireEvent.click(screen.getByTestId('chip-overLimit')));
  });

  it('draws the empty state without Clear filters when there is nobody and no filter', () => {
    render(<Harness users={[]} />);
    expect(screen.getByTestId('user-empty').textContent).toBe('No users match.');
    expect(screen.queryByTestId('clear-filters')).toBeNull();
    expect(screen.getByTestId('user-total').textContent).toBe('0');
    expect(screen.getByTestId('chip-role-ALL-count').textContent).toBe('0');
  });

  it('asks to close only when a filter takes the open reader out, never for a page, sort or refresh', () => {
    const onFiltered = vi.fn();
    render(<Harness users={[...PEOPLE, ...Array.from({ length: 8 }, (_, i) => user(i + 10))]} selectedId={1} onSelectionFiltered={onFiltered} />);
    fireEvent.click(screen.getByTestId('users-sort-username'));
    fireEvent.click(screen.getByTestId('pagination-next'));
    fireEvent.click(screen.getByTestId('reload'));
    expect(onFiltered).not.toHaveBeenCalled();
    search('user-search', 'u0');
    expect(onFiltered).toHaveBeenCalledTimes(1);
  });

  it('keeps the reader still in the filtered set open, and focus in the search box', () => {
    const onFiltered = vi.fn();
    render(<Harness selectedId={3} onSelectionFiltered={onFiltered} />);
    const input = screen.getByTestId('user-search');
    input.focus();
    search('user-search', 'u03');
    expect(onFiltered).not.toHaveBeenCalled();
    search('user-search', 'u02');
    expect(onFiltered).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(input);
  });

  it('hands the user to onSelect from the keyboard, and sorts from the headers', async () => {
    const actor = userEvent.setup();
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    screen.getByTestId('users-row-2').focus();
    await actor.keyboard(' ');
    expect(onSelect).toHaveBeenCalledWith(PEOPLE[1]);
    screen.getByTestId('users-sort-username').focus();
    await actor.keyboard('{Enter}');
    expect(rowIds('users')).toEqual(['5', '4', '3', '2', '1']);
    await actor.tab();
    expect(document.activeElement).toBe(screen.getByTestId('users-sort-role'));
  });

  it('pages ten at a time, and returns to the first page when the filtered count changes', () => {
    render(<Harness users={Array.from({ length: 12 }, (_, i) => user(i + 1))} />);
    expect(screen.getByTestId('pagination-summary').textContent).toBe('1–10 of 12');
    fireEvent.click(screen.getByTestId('pagination-next'));
    search('user-search', 'u1');
    expect(rowIds('users')).toEqual(['1', '10', '11', '12']); // u1@example.com matches too
    expect(screen.queryByTestId('pagination')).toBeNull();
  });

  it('gives the pager the number of matches, not the number of readers', () => {
    const readers = Array.from({ length: 25 }, (_, i) => user(i + 1, { role: i < 12 ? 'PRO_USER' : 'LITE_USER' }));
    render(<Harness users={readers} />);
    fireEvent.click(screen.getByTestId('chip-role-PRO_USER'));
    expect(screen.getByTestId('pagination-summary')).toHaveTextContent('1–10 of 12');
  });
});
