import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import AreasSection from '../components/AreasSection.jsx';

vi.mock('../api/areaApi', () => ({
  fetchAreas: vi.fn(),
  fetchUncoveredLocations: vi.fn(),
  createArea: vi.fn(),
  updateArea: vi.fn(),
  setAreaLocations: vi.fn(),
  deleteArea: vi.fn(),
}));

import {
  fetchAreas, fetchUncoveredLocations, createArea, updateArea, setAreaLocations, deleteArea,
} from '../api/areaApi';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function clash(message) {
  return Object.assign(new Error('Request failed with status code 409'), {
    response: { status: 409, data: { error: message } },
  });
}

const LOCATIONS = [
  { id: 1, name: 'Walltown Crags', enabled: true },
  { id: 2, name: 'Cawfields', enabled: true },
];
const WALL = { id: 7, name: "Hadrian's Wall", aliases: ['Roman Wall'], locationIds: [1, 2] };
const KIELDER = { id: 8, name: 'Kielder', aliases: [], locationIds: [1] };
const NORTH = { id: 9, name: 'North', kind: 'SUB_REGION', regionName: 'Northumberland', aliases: [], locationIds: [1] };

const row = (id) => within(screen.getByTestId(`area-row-${id}`));
const openEditor = async (id) => {
  fireEvent.click(await screen.findByTestId(`area-edit-${id}`));
  return within(screen.getByTestId(`area-editor-${id}`));
};

describe('AreasSection state steps', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchAreas.mockResolvedValue([WALL, KIELDER]);
    fetchUncoveredLocations.mockResolvedValue([]);
  });

  it('shows the loading line, and not the empty line, until the areas arrive', async () => {
    const pending = deferred();
    fetchAreas.mockReturnValue(pending.promise);
    render(<AreasSection locations={LOCATIONS} />);
    expect(screen.getByText('Loading areas...')).toBeInTheDocument();
    expect(screen.queryByTestId('areas-empty')).not.toBeInTheDocument();

    pending.resolve([]);
    expect(await screen.findByTestId('areas-empty')).toBeInTheDocument();
    expect(screen.queryByText('Loading areas...')).not.toBeInTheDocument();
  });

  it('shows the new location names in the picker after the locations prop changes', async () => {
    const view = render(<AreasSection locations={LOCATIONS} />);
    const editor = await openEditor(7);
    expect(editor.getByRole('checkbox', { name: 'Walltown Crags' })).toBeInTheDocument();

    view.rerender(<AreasSection locations={[{ id: 1, name: 'Renamed Crags', enabled: true }]} />);
    expect(editor.getByRole('checkbox', { name: 'Renamed Crags' })).toBeInTheDocument();
    expect(editor.queryByRole('checkbox', { name: 'Walltown Crags' })).not.toBeInTheDocument();
  });

  it('shows the new location name in a sub-region member list after the locations prop changes', async () => {
    fetchAreas.mockResolvedValue([NORTH]);
    const view = render(<AreasSection locations={LOCATIONS} />);
    const editor = await openEditor(9);
    expect(editor.getByText('Walltown Crags')).toBeInTheDocument();

    view.rerender(<AreasSection locations={[{ id: 1, name: 'Renamed Crags', enabled: true }]} />);
    expect(editor.getByText('Renamed Crags')).toBeInTheDocument();
  });

  it('clears the previous create failure as soon as the next request starts', async () => {
    createArea.mockRejectedValueOnce(clash('Name taken'));
    render(<AreasSection locations={LOCATIONS} />);
    fireEvent.click(await screen.findByTestId('add-area-btn'));
    fireEvent.click(screen.getByTestId('area-create-btn'));
    expect(await screen.findByTestId('area-error')).toHaveTextContent('Name taken');

    createArea.mockReturnValue(deferred().promise);
    fireEvent.click(screen.getByTestId('area-create-btn'));
    expect(screen.queryByTestId('area-error')).not.toBeInTheDocument();
  });

  it('hides the names "Saved" line when a later members save fails', async () => {
    updateArea.mockResolvedValue({ ...WALL, name: 'Wall' });
    setAreaLocations.mockRejectedValue(clash('Members refused'));
    render(<AreasSection locations={LOCATIONS} />);
    const editor = await openEditor(7);
    fireEvent.click(editor.getByTestId('area-save-names'));
    expect(await editor.findByTestId('area-saved')).toBeInTheDocument();

    fireEvent.click(editor.getByTestId('area-save-members'));
    expect(await editor.findByTestId('area-error')).toHaveTextContent('Members refused');
    expect(editor.queryByTestId('area-saved')).not.toBeInTheDocument();
  });

  it('hides the members "Saved" line when a later names save fails', async () => {
    setAreaLocations.mockResolvedValue(WALL);
    updateArea.mockRejectedValue(clash('Names refused'));
    render(<AreasSection locations={LOCATIONS} />);
    const editor = await openEditor(7);
    fireEvent.click(editor.getByTestId('area-save-members'));
    expect(await editor.findByTestId('area-saved')).toBeInTheDocument();

    fireEvent.click(editor.getByTestId('area-save-names'));
    expect(await editor.findByTestId('area-error')).toHaveTextContent('Names refused');
    expect(editor.queryByTestId('area-saved')).not.toBeInTheDocument();
  });

  it('keeps one area\'s "Saved" line when a different area is deleted', async () => {
    updateArea.mockResolvedValue(WALL);
    deleteArea.mockResolvedValue(undefined);
    render(<AreasSection locations={LOCATIONS} />);
    const editor = await openEditor(7);
    fireEvent.click(editor.getByTestId('area-save-names'));
    expect(await editor.findByTestId('area-saved')).toBeInTheDocument();

    fireEvent.click(row(8).getByRole('button', { name: 'Delete' }));
    fireEvent.click(row(8).getByRole('button', { name: 'Delete area' }));
    await waitFor(() => expect(screen.queryByTestId('area-row-8')).not.toBeInTheDocument());
    expect(editor.getByTestId('area-saved')).toBeInTheDocument();
  });

  it('removes only the deleted area from the list', async () => {
    deleteArea.mockResolvedValue(undefined);
    render(<AreasSection locations={LOCATIONS} />);
    await screen.findByTestId('area-row-7');
    fireEvent.click(row(8).getByRole('button', { name: 'Delete' }));
    fireEvent.click(row(8).getByRole('button', { name: 'Delete area' }));
    await waitFor(() => expect(screen.queryByTestId('area-row-8')).not.toBeInTheDocument());
    expect(screen.getByTestId('area-row-7')).toBeInTheDocument();
    expect(deleteArea).toHaveBeenCalledWith(8);
  });

  it('closes a delete confirm when another area is opened for editing', async () => {
    render(<AreasSection locations={LOCATIONS} />);
    await screen.findByTestId('area-row-7');
    fireEvent.click(row(7).getByRole('button', { name: 'Delete' }));
    expect(screen.getByTestId('area-delete-confirm-7')).toBeInTheDocument();

    fireEvent.click(row(8).getByRole('button', { name: 'Edit' }));
    expect(screen.queryByTestId('area-delete-confirm-7')).not.toBeInTheDocument();
    expect(screen.getByTestId('area-editor-8')).toBeInTheDocument();
  });

  it('closes an open editor when another area is opened for editing', async () => {
    render(<AreasSection locations={LOCATIONS} />);
    await openEditor(7);
    fireEvent.click(row(8).getByRole('button', { name: 'Edit' }));
    expect(screen.queryByTestId('area-editor-7')).not.toBeInTheDocument();
    expect(screen.getByTestId('area-editor-8')).toBeInTheDocument();
  });

  it('closes an open editor when Add Area is pressed', async () => {
    render(<AreasSection locations={LOCATIONS} />);
    await openEditor(7);
    fireEvent.click(screen.getByTestId('add-area-btn'));
    expect(screen.queryByTestId('area-editor-7')).not.toBeInTheDocument();
    expect(screen.getByTestId('area-create-form')).toBeInTheDocument();
  });

  it('starts the create form empty and without the old error when Add Area is pressed again', async () => {
    createArea.mockRejectedValue(clash('Name taken'));
    render(<AreasSection locations={LOCATIONS} />);
    fireEvent.click(await screen.findByTestId('add-area-btn'));
    const form = within(screen.getByTestId('area-create-form'));
    fireEvent.change(form.getByLabelText('Area name'), { target: { value: 'Typed name' } });
    fireEvent.change(form.getByLabelText('Also known as (comma-separated, each at least two words)'), { target: { value: 'Typed alias' } });
    fireEvent.click(form.getByTestId('area-create-btn'));
    expect(await form.findByTestId('area-error')).toHaveTextContent('Name taken');

    fireEvent.click(screen.getByTestId('add-area-btn'));
    expect(form.getByLabelText('Area name')).toHaveValue('');
    expect(form.getByLabelText('Also known as (comma-separated, each at least two words)')).toHaveValue('');
    expect(form.queryByTestId('area-error')).not.toBeInTheDocument();
  });

  it('forgets the create failure after Cancel', async () => {
    createArea.mockRejectedValue(clash('Name taken'));
    render(<AreasSection locations={LOCATIONS} />);
    fireEvent.click(await screen.findByTestId('add-area-btn'));
    fireEvent.click(screen.getByTestId('area-create-btn'));
    expect(await screen.findByTestId('area-error')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('area-create-form')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('add-area-btn'));
    expect(screen.queryByTestId('area-error')).not.toBeInTheDocument();
  });

  it('forgets the "Saved" line and the filter text after the editor is closed and reopened', async () => {
    updateArea.mockResolvedValue(WALL);
    render(<AreasSection locations={LOCATIONS} />);
    const editor = await openEditor(7);
    fireEvent.change(editor.getByLabelText('Filter places'), { target: { value: 'cawf' } });
    fireEvent.click(editor.getByTestId('area-save-names'));
    expect(await editor.findByTestId('area-saved')).toBeInTheDocument();

    fireEvent.click(row(7).getByRole('button', { name: 'Close' }));
    fireEvent.click(row(7).getByRole('button', { name: 'Edit' }));
    const reopened = within(screen.getByTestId('area-editor-7'));
    expect(reopened.queryByTestId('area-saved')).not.toBeInTheDocument();
    expect(reopened.getByLabelText('Filter places')).toHaveValue('');
  });

  it('clears a delete failure when Delete is pressed again on the same area', async () => {
    deleteArea.mockRejectedValue(clash('Still has places'));
    render(<AreasSection locations={LOCATIONS} />);
    await screen.findByTestId('area-row-7');
    fireEvent.click(row(7).getByRole('button', { name: 'Delete' }));
    fireEvent.click(row(7).getByRole('button', { name: 'Delete area' }));
    expect(await row(7).findByTestId('area-error')).toHaveTextContent('Still has places');

    fireEvent.click(row(7).getByRole('button', { name: 'Delete' }));
    expect(row(7).queryByTestId('area-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('area-delete-confirm-7')).toBeInTheDocument();
  });
});
