import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LocationPanelSlot from '../components/locations/LocationPanelSlot.jsx';

vi.mock('../components/locations/LocationAddForm.jsx', () => ({
  default: ({ add, regions, subRegions, onSubmit, onCancel }) => (
    <div aria-label={`add form ${add.tag} ${regions.length} ${subRegions.length}`}>
      <button type="button" onClick={onSubmit}>add-submit</button>
      <button type="button" onClick={onCancel}>add-cancel</button>
    </div>
  ),
}));
vi.mock('../components/locations/LocationEditForm.jsx', () => ({
  default: ({ location, editor, aliasesFailed, onClose, onCancel }) => (
    <div aria-label={`edit form ${location.id} ${editor.tag} ${aliasesFailed}`}>
      <button type="button" onClick={onClose}>edit-close</button>
      <button type="button" onClick={onCancel}>edit-cancel</button>
    </div>
  ),
}));
vi.mock('../components/locations/LocationPanel.jsx', () => ({
  default: (p) => (
    <div
      aria-label={`panel ${p.location.id} toggling=${p.toggling} stored=${p.failureLocation?.id} `
        + `unroutable=${JSON.stringify(p.unroutable)} toggleError=[${p.toggleError}] resetting=${p.resetting} `
        + `resetError=${JSON.stringify(p.resetError)}`}
    >
      <button type="button" onClick={p.onClose}>panel-close</button>
      <button type="button" onClick={p.onEdit}>panel-edit</button>
      <button type="button" onClick={p.onToggle}>panel-toggle</button>
      <button type="button" onClick={() => p.onReset('fallback')}>panel-reset</button>
    </div>
  ),
}));

const SELECTED = { id: 5, name: 'Blea Tarn' };

function setup(overrides = {}) {
  const props = {
    adding: false,
    editing: false,
    selected: SELECTED,
    stored: { id: 5, name: 'Blea Tarn' },
    editor: { tag: 'ed', start: vi.fn() },
    add: { tag: 'ad' },
    toggle: { toggle: vi.fn(), pendingIds: new Set(), error: null },
    failureReset: { pending: new Set(), errors: {}, reset: vi.fn() },
    unroutable: new Map(),
    regions: [{ id: 1 }],
    subRegions: [{ id: 2 }, { id: 3 }],
    aliasesFailed: false,
    onSubmit: vi.fn(),
    onClose: vi.fn(),
    onCancelEdit: vi.fn(),
    ...overrides,
  };
  render(<LocationPanelSlot {...props} />);
  return props;
}

describe('LocationPanelSlot', () => {
  it('renders the Add location form while adding, wired to submit and close', async () => {
    const props = setup({ adding: true });
    expect(screen.getByLabelText('add form ad 1 2')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'add-submit' }));
    await userEvent.click(screen.getByRole('button', { name: 'add-cancel' }));
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onCancelEdit).not.toHaveBeenCalled();
  });

  it('prefers the Add location form over a selection that is being edited', () => {
    setup({ adding: true, editing: true });
    expect(screen.getByLabelText('add form ad 1 2')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^edit form/)).toBeNull();
  });

  it('renders the edit form for the selected location, with close and cancel wired separately', async () => {
    const props = setup({ editing: true, aliasesFailed: true });
    expect(screen.getByLabelText('edit form 5 ed true')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'edit-close' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onCancelEdit).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'edit-cancel' }));
    expect(props.onCancelEdit).toHaveBeenCalledTimes(1);
  });

  it('renders the location panel with its idle state, and wires edit, toggle, reset and close', async () => {
    const props = setup();
    expect(screen.getByLabelText(
      'panel 5 toggling=false stored=5 unroutable=null toggleError=[] resetting=false resetError=null',
    )).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'panel-edit' }));
    expect(props.editor.start).toHaveBeenCalledWith(SELECTED);
    await userEvent.click(screen.getByRole('button', { name: 'panel-toggle' }));
    expect(props.toggle.toggle).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'panel-reset' }));
    expect(props.failureReset.reset).toHaveBeenCalledWith('Blea Tarn', 'fallback');
    await userEvent.click(screen.getByRole('button', { name: 'panel-close' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('passes the toggling, unroutable, toggle error and reset state of the selected location to the panel', () => {
    setup({
      toggle: { toggle: vi.fn(), pendingIds: new Set([5]), error: { id: 5, message: 'Server said no' } },
      failureReset: { pending: new Set(['Blea Tarn']), errors: { 'Blea Tarn': 'Reset failed' }, reset: vi.fn() },
      unroutable: new Map([[5, { reason: 'x' }]]),
    });
    expect(screen.getByLabelText(
      'panel 5 toggling=true stored=5 unroutable={"reason":"x"} toggleError=[Server said no] resetting=true '
      + 'resetError="Reset failed"',
    )).toBeInTheDocument();
  });

  it('shows no toggle error that belongs to another location', () => {
    setup({ toggle: { toggle: vi.fn(), pendingIds: new Set([9]), error: { id: 9, message: 'Elsewhere' } } });
    expect(screen.getByLabelText(
      'panel 5 toggling=false stored=5 unroutable=null toggleError=[] resetting=false resetError=null',
    )).toBeInTheDocument();
  });

  it('renders nothing when nothing is selected and nothing is being added', () => {
    const { container } = render(
      <LocationPanelSlot
        adding={false} editing={false} editor={{}} add={{}} toggle={{}} failureReset={{}} unroutable={new Map()}
        regions={[]} subRegions={[]} aliasesFailed={false} onSubmit={() => {}} onClose={() => {}}
        onCancelEdit={() => {}}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
