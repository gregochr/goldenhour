import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RegionPanelSlot from '../components/regions/RegionPanelSlot.jsx';

vi.mock('../components/regions/RegionForm.jsx', () => ({
  default: ({ mode, region = null, onClose, onCancel, onSaved, onRefresh }) => (
    <div data-testid="form" aria-label={`form ${mode} ${region ? region.id : 'none'}`}>
      <button type="button" onClick={onClose}>form-close</button>
      <button type="button" onClick={onCancel}>form-cancel</button>
      <button type="button" onClick={() => onSaved('saved')}>form-save</button>
      <button type="button" onClick={onRefresh}>form-refresh</button>
    </div>
  ),
}));
vi.mock('../components/regions/RegionPanel.jsx', () => ({
  default: ({ region, onClose, onRename, onEditBase, onToggle, toggling, toggleError }) => (
    <div data-testid="panel" aria-label={`panel ${region.id} ${toggling} [${toggleError}]`}>
      <button type="button" onClick={onClose}>panel-close</button>
      <button type="button" onClick={onRename}>panel-rename</button>
      <button type="button" onClick={onEditBase}>panel-base</button>
      <button type="button" onClick={() => onToggle(region)}>panel-toggle</button>
    </div>
  ),
}));

function setup(overrides = {}) {
  const props = {
    adding: false,
    selected: { id: 5, name: 'Lakes' },
    mode: 'view',
    toggling: false,
    toggleError: null,
    onClose: vi.fn(),
    onSetMode: vi.fn(),
    onSaved: vi.fn(),
    onRefresh: vi.fn(),
    onToggle: vi.fn(),
    ...overrides,
  };
  const view = render(<RegionPanelSlot {...props} />);
  return { props, view };
}

describe('RegionPanelSlot', () => {
  it('renders the Add region form while adding, wired to close, cancel, save and refresh', async () => {
    const { props } = setup({ adding: true });
    expect(screen.getByLabelText('form add none')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'form-close' }));
    await userEvent.click(screen.getByRole('button', { name: 'form-cancel' }));
    expect(props.onClose).toHaveBeenCalledTimes(2);
    await userEvent.click(screen.getByRole('button', { name: 'form-save' }));
    expect(props.onSaved).toHaveBeenCalledWith('saved');
    await userEvent.click(screen.getByRole('button', { name: 'form-refresh' }));
    expect(props.onRefresh).toHaveBeenCalledTimes(1);
    expect(props.onSetMode).not.toHaveBeenCalled();
  });

  it('prefers the Add region form over a selected region', () => {
    setup({ adding: true, mode: 'rename' });
    expect(screen.getByLabelText('form add none')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^panel/)).toBeNull();
  });

  it('renders the Rename form for a selected region, whose cancel steps back to the view', async () => {
    const { props } = setup({ mode: 'rename' });
    expect(screen.getByLabelText('form rename 5')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'form-cancel' }));
    expect(props.onSetMode).toHaveBeenCalledWith('view');
    expect(props.onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'form-close' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('renders the Edit base form for a selected region', () => {
    setup({ mode: 'base' });
    expect(screen.getByLabelText('form base 5')).toBeInTheDocument();
  });

  it('remounts the form when the mode changes for the same region', () => {
    const { props, view } = setup({ mode: 'rename' });
    const first = screen.getByTestId('form');
    view.rerender(<RegionPanelSlot {...props} mode="base" />);
    expect(screen.getByTestId('form')).not.toBe(first);
  });

  it('renders the region panel on the view mode, wired to close, rename, edit base and toggle', async () => {
    const { props } = setup({ toggling: true, toggleError: { id: 5, message: 'Nope.' } });
    expect(screen.getByLabelText('panel 5 true [Nope.]')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'panel-close' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'panel-rename' }));
    expect(props.onSetMode).toHaveBeenLastCalledWith('rename');
    await userEvent.click(screen.getByRole('button', { name: 'panel-base' }));
    expect(props.onSetMode).toHaveBeenLastCalledWith('base');
    await userEvent.click(screen.getByRole('button', { name: 'panel-toggle' }));
    expect(props.onToggle).toHaveBeenCalledWith({ id: 5, name: 'Lakes' });
  });

  it('shows no toggle sentence under a region the error does not belong to', () => {
    setup({ toggleError: { id: 9, message: 'Nope.' } });
    expect(screen.getByLabelText('panel 5 false []')).toBeInTheDocument();
  });

  it('renders nothing with no selection and not adding', () => {
    const { view } = setup({ selected: null });
    expect(view.container).toBeEmptyDOMElement();
  });
});
