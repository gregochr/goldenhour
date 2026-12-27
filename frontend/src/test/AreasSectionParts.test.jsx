import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import {
  AreasHeader, UncoveredLine, NameFields, CreateForm, AreaSummary, DeleteConfirm, SubRegionMembers,
  MemberPicker, AreaEditor, AreaRow,
} from '../components/AreasSectionParts.jsx';

const NAMED = { id: 7, name: "Hadrian's Wall", kind: 'NAMED', aliases: ['Roman Wall'], locationIds: [1, 2] };
const SUB = { id: 9, name: 'North', kind: 'SUB_REGION', regionName: 'Northumberland', aliases: [], locationIds: [1, 5] };
const LOCS = [{ id: 1, name: 'Bamburgh', enabled: true }, { id: 2, name: 'Craster', enabled: false }];

describe('AreasSectionParts', () => {
  it('AreasHeader shows the add button and calls onAdd', () => {
    const onAdd = vi.fn();
    render(<AreasHeader loadError="" busy={false} onAdd={onAdd} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add Area' }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('AreasHeader hides the add button after a load error and disables it while busy', () => {
    const { rerender } = render(<AreasHeader loadError="Could not load areas." busy={false} onAdd={vi.fn()} />);
    expect(screen.queryByRole('button', { name: '+ Add Area' })).toBeNull();
    rerender(<AreasHeader loadError="" busy onAdd={vi.fn()} />);
    expect(screen.getByRole('button', { name: '+ Add Area' }).disabled).toBe(true);
  });

  it('UncoveredLine names the first twelve and counts the rest', () => {
    const list = Array.from({ length: 14 }, (_, i) => ({ name: `L${i}`, regionName: `R${i}` }));
    render(<UncoveredLine uncovered={list} />);
    expect(screen.getByTestId('areas-uncovered').textContent).toBe(
      '14 enabled locations have no sub-region: L0 (R0), L1 (R1), L2 (R2), L3 (R3), L4 (R4), L5 (R5), '
      + 'L6 (R6), L7 (R7), L8 (R8), L9 (R9), L10 (R10), L11 (R11), and 2 more',
    );
  });

  it('UncoveredLine uses the singular for one location', () => {
    render(<UncoveredLine uncovered={[{ name: 'Only', regionName: 'North' }]} />);
    expect(screen.getByTestId('areas-uncovered').textContent).toBe('1 enabled location has no sub-region: Only (North)');
  });

  it('NameFields wires labels to inputs and reports typing', () => {
    const onNameChange = vi.fn();
    const onAliasChange = vi.fn();
    render(
      <NameFields prefix="p" nameText="N" aliasText="A" onNameChange={onNameChange} onAliasChange={onAliasChange} />,
    );
    fireEvent.change(screen.getByLabelText('Area name'), { target: { value: 'New' } });
    fireEvent.change(screen.getByLabelText('Also known as (comma-separated, each at least two words)'), { target: { value: 'a b' } });
    expect(onNameChange).toHaveBeenCalledWith('New');
    expect(onAliasChange).toHaveBeenCalledWith('a b');
  });

  it('NameFields uses the one-word label for a sub-region', () => {
    render(<NameFields prefix="p" subRegion nameText="" aliasText="" onNameChange={vi.fn()} onAliasChange={vi.fn()} />);
    expect(screen.getByLabelText('Also known as (comma-separated, one word or more each)')).toBeTruthy();
  });

  describe('CreateForm', () => {
    const props = {
      nameText: '', aliasText: '', onNameChange: vi.fn(), onAliasChange: vi.fn(), busy: false,
    };

    it('shows Create, calls the callbacks and shows no error by default', () => {
      const onCancel = vi.fn();
      const onCreate = vi.fn();
      render(<CreateForm {...props} onCancel={onCancel} onCreate={onCreate} />);
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      fireEvent.click(screen.getByRole('button', { name: 'Create' }));
      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(onCreate).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('area-error')).toBeNull();
    });

    it('shows Saving... and disables both buttons while busy, with the scoped error', () => {
      render(<CreateForm {...props} busy error={{ key: 'new', message: 'Clash' }} onCancel={vi.fn()} onCreate={vi.fn()} />);
      expect(screen.getByRole('button', { name: 'Saving...' }).disabled).toBe(true);
      expect(screen.getByRole('button', { name: 'Cancel' }).disabled).toBe(true);
      expect(screen.getByTestId('area-error').textContent).toBe('Clash');
    });
  });

  describe('AreaSummary', () => {
    it('shows the four lines and Edit/Delete callbacks', () => {
      const onToggleEdit = vi.fn();
      const onAskDelete = vi.fn();
      render(<AreaSummary area={NAMED} editing={false} busy={false} onToggleEdit={onToggleEdit} onAskDelete={onAskDelete} />);
      expect(screen.getByTestId('area-name-7').textContent).toBe("Hadrian's Wall");
      expect(screen.getByTestId('area-kind-7').textContent).toBe('Named area');
      expect(screen.getByTestId('area-aliases-7').textContent).toBe('Also: Roman Wall');
      expect(screen.getByTestId('area-count-7').textContent).toBe('2 places');
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      expect(onToggleEdit).toHaveBeenCalledTimes(1);
      expect(onAskDelete).toHaveBeenCalledTimes(1);
    });

    it('says Close while editing and disables both buttons while busy', () => {
      render(<AreaSummary area={SUB} editing busy onToggleEdit={vi.fn()} onAskDelete={vi.fn()} />);
      expect(screen.getByRole('button', { name: 'Close' }).disabled).toBe(true);
      expect(screen.getByRole('button', { name: 'Delete' }).disabled).toBe(true);
      expect(screen.getByTestId('area-kind-9').textContent).toBe('Sub-region of Northumberland');
    });
  });

  describe('DeleteConfirm', () => {
    it('asks, and Keep and Delete area call back', () => {
      const onKeep = vi.fn();
      const onConfirm = vi.fn();
      render(<DeleteConfirm area={NAMED} busy={false} onKeep={onKeep} onConfirm={onConfirm} />);
      expect(screen.getByText("Delete Hadrian's Wall? Its places stay; only the area goes.")).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
      fireEvent.click(screen.getByRole('button', { name: 'Delete area' }));
      expect(onKeep).toHaveBeenCalledTimes(1);
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('area-error')).toBeNull();
    });

    it('shows the scoped error beside the buttons and disables them while busy', () => {
      render(<DeleteConfirm area={SUB} busy error={{ key: 'delete-9', message: 'Still has places' }} onKeep={vi.fn()} onConfirm={vi.fn()} />);
      expect(screen.getByTestId('area-error').textContent).toBe('Still has places');
      expect(screen.getByRole('button', { name: 'Keep' }).disabled).toBe(true);
      expect(screen.getByText('Delete North? Only a sub-region with no locations can be deleted.')).toBeTruthy();
    });
  });

  describe('SubRegionMembers', () => {
    it('lists members by name, falling back to the id', () => {
      render(<SubRegionMembers area={SUB} locationNames={new Map([[1, 'Bamburgh']])} />);
      const list = screen.getByRole('list');
      expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Bamburgh', 'Location 5']);
      expect(screen.getByText('Places in this sub-region (2)')).toBeTruthy();
    });

    it('says there are no places yet for an empty sub-region', () => {
      render(<SubRegionMembers area={{ ...SUB, locationIds: [] }} locationNames={new Map()} />);
      expect(screen.getByText('No places yet.')).toBeTruthy();
    });
  });

  describe('MemberPicker', () => {
    const base = {
      area: NAMED, members: new Set([1]), memberFilter: '', onFilterChange: vi.fn(), shownLocations: LOCS, onToggle: vi.fn(),
    };

    it('shows the selected count, marks a disabled place and reports toggles by id', () => {
      const onToggle = vi.fn();
      render(<MemberPicker {...base} onToggle={onToggle} />);
      expect(screen.getByText('Places in this area (1 selected)')).toBeTruthy();
      expect((screen.getByRole('checkbox', { name: 'Bamburgh' })).checked).toBe(true);
      const craster = screen.getByRole('checkbox', { name: 'Craster (disabled)' });
      expect(craster.checked).toBe(false);
      fireEvent.click(craster);
      expect(onToggle).toHaveBeenCalledWith(2);
      expect(screen.queryByText('No places match.')).toBeNull();
    });

    it('reports the filter text', () => {
      const onFilterChange = vi.fn();
      render(<MemberPicker {...base} onFilterChange={onFilterChange} />);
      fireEvent.change(screen.getByLabelText('Filter places'), { target: { value: 'cra' } });
      expect(onFilterChange).toHaveBeenCalledWith('cra');
    });

    it('says no places match when the filtered list is empty', () => {
      render(<MemberPicker {...base} shownLocations={[]} />);
      expect(screen.getByText('No places match.')).toBeTruthy();
    });
  });

  describe('AreaEditor', () => {
    const base = {
      busy: false, nameText: 'N', aliasText: 'A', onNameChange: vi.fn(), onAliasChange: vi.fn(), onSaveNames: vi.fn(),
      namesSaved: false, membersSaved: false, onSaveMembers: vi.fn(), locationNames: new Map([[1, 'Bamburgh']]),
      members: new Set([1]), memberFilter: '', onFilterChange: vi.fn(), shownLocations: LOCS, onToggle: vi.fn(),
    };

    it('a named area gets the picker, both save buttons and no saved or error text', () => {
      const onSaveNames = vi.fn();
      const onSaveMembers = vi.fn();
      render(<AreaEditor {...base} area={NAMED} onSaveNames={onSaveNames} onSaveMembers={onSaveMembers} />);
      fireEvent.click(screen.getByRole('button', { name: 'Save names' }));
      fireEvent.click(screen.getByRole('button', { name: 'Save members' }));
      expect(onSaveNames).toHaveBeenCalledTimes(1);
      expect(onSaveMembers).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('group', { name: 'Places in this area (1 selected)' })).toBeTruthy();
      expect(screen.queryByTestId('area-saved')).toBeNull();
      expect(screen.queryByTestId('area-error')).toBeNull();
    });

    it('a sub-region gets read-only members and no member save button', () => {
      render(<AreaEditor {...base} area={SUB} />);
      expect(screen.getByText('Places in this sub-region (2)')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Save members' })).toBeNull();
      expect(screen.getByLabelText('Also known as (comma-separated, one word or more each)')).toBeTruthy();
    });

    it('shows Saved after names for any kind, and after members for a named area only', () => {
      const { rerender } = render(<AreaEditor {...base} area={SUB} namesSaved />);
      expect(screen.getAllByTestId('area-saved')).toHaveLength(1);
      rerender(<AreaEditor {...base} area={SUB} membersSaved />);
      expect(screen.queryByTestId('area-saved')).toBeNull();
      rerender(<AreaEditor {...base} area={NAMED} membersSaved />);
      expect(screen.getAllByTestId('area-saved')).toHaveLength(1);
    });

    it('shows the scoped error at the foot', () => {
      render(<AreaEditor {...base} area={NAMED} error={{ key: 'edit-7', message: 'Clash' }} />);
      expect(screen.getByTestId('area-error').textContent).toBe('Clash');
    });
  });

  describe('AreaRow', () => {
    const fields = { nameText: 'N', aliasText: 'A', onNameChange: vi.fn(), onAliasChange: vi.fn() };
    const picker = {
      locationNames: new Map(), members: new Set(), memberFilter: '', onFilterChange: vi.fn(), shownLocations: LOCS, onToggle: vi.fn(),
    };
    const mkActions = () => ({
      onClose: vi.fn(), onEdit: vi.fn(), onAskDelete: vi.fn(), onKeep: vi.fn(), onDelete: vi.fn(), onSaveNames: vi.fn(), onSaveMembers: vi.fn(),
    });
    const renderRow = (props, actions = mkActions()) => render(
      <ul>
        <AreaRow area={NAMED} busy={false} editing={false} confirming={false} failure={null} saved={null} fields={fields} picker={picker} actions={actions} {...props} />
      </ul>,
    );

    it('Edit opens the editor with the area, Delete asks with its id', () => {
      const actions = mkActions();
      renderRow({}, actions);
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      expect(actions.onEdit).toHaveBeenCalledWith(NAMED);
      expect(actions.onAskDelete).toHaveBeenCalledWith(7);
      expect(actions.onClose).not.toHaveBeenCalled();
    });

    it('Close closes while editing', () => {
      const actions = mkActions();
      renderRow({ editing: true }, actions);
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(actions.onClose).toHaveBeenCalledTimes(1);
      expect(actions.onEdit).not.toHaveBeenCalled();
    });

    it('confirming shows the delete confirm and Delete area passes the id', () => {
      const actions = mkActions();
      renderRow({ confirming: true }, actions);
      fireEvent.click(screen.getByRole('button', { name: 'Delete area' }));
      fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
      expect(actions.onDelete).toHaveBeenCalledWith(7);
      expect(actions.onKeep).toHaveBeenCalledTimes(1);
    });

    it('shows a delete failure only for this area and an edit failure only for this area', () => {
      renderRow({ confirming: true, editing: true, failure: { key: 'delete-7', message: 'D' } });
      expect(screen.getAllByTestId('area-error').map((e) => e.textContent)).toEqual(['D']);
    });

    it('ignores a failure scoped to another area', () => {
      renderRow({ confirming: true, editing: true, failure: { key: 'edit-8', message: 'Other' } });
      expect(screen.queryByTestId('area-error')).toBeNull();
    });

    it('shows an edit failure and the matching saved markers in the editor', () => {
      renderRow({ editing: true, failure: { key: 'edit-7', message: 'E' }, saved: 'members-7' });
      expect(screen.getAllByTestId('area-error').map((e) => e.textContent)).toEqual(['E']);
      expect(screen.getAllByTestId('area-saved')).toHaveLength(1);
    });

    it('ignores a saved marker for another area', () => {
      renderRow({ editing: true, saved: 'names-8' });
      expect(screen.queryByTestId('area-saved')).toBeNull();
    });

    it('renders no confirm and no editor by default', () => {
      renderRow({});
      expect(screen.queryByTestId('area-delete-confirm-7')).toBeNull();
      expect(screen.queryByTestId('area-editor-7')).toBeNull();
    });
  });
});
