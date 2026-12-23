import { createRef } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import DangerZoneSection from '../components/settings/DangerZoneSection.jsx';

const deletion = (over = {}) => ({
  deleteOpen: false,
  deletePassword: '',
  setDeletePassword: vi.fn(),
  deleting: false,
  deleteError: null,
  setDeleteError: vi.fn(),
  deleteOpenerRef: createRef(),
  deletePasswordRef: createRef(),
  deleteHeadingId: 'h',
  deleteSentenceId: 's',
  deleteErrorId: 'e',
  openDelete: vi.fn(),
  cancelDelete: vi.fn(),
  handleDelete: vi.fn((e) => e.preventDefault()),
  ...over,
});
const draw = (over) => {
  const d = deletion(over);
  render(<DangerZoneSection deletion={d} />);
  return d;
};
const field = () => screen.getByTestId('settings-delete-password');
const confirm = () => screen.getByTestId('settings-delete-confirm');
const cancel = () => screen.getByTestId('settings-delete-cancel');

describe('DangerZoneSection', () => {
  it('collapsed: a heading and an opener carrying the ref', () => {
    const d = draw();
    expect(screen.getByRole('heading', { level: 3, name: 'Danger zone' })).toHaveAttribute('id', 'h');
    const opener = screen.getByRole('button', { name: 'Delete account' });
    expect(d.deleteOpenerRef.current).toBe(opener);
    expect(screen.queryByTestId('settings-delete-region')).not.toBeInTheDocument();
    fireEvent.click(opener);
    expect(d.openDelete).toHaveBeenCalledTimes(1);
  });

  it('open: a group named by the heading, described by the sentence, with an empty Delete disabled', () => {
    const d = draw({ deleteOpen: true });
    const region = screen.getByRole('group', { name: 'Danger zone' });
    expect(region).toHaveAccessibleDescription(/It cannot be undone\.$/);
    expect(d.deletePasswordRef.current).toBe(field());
    expect(field()).toHaveAttribute('autocomplete', 'current-password');
    expect(field()).not.toHaveAttribute('aria-describedby');
    expect(field()).not.toHaveAttribute('aria-invalid', 'true');
    expect(confirm()).toBeDisabled();
    expect(confirm()).toHaveTextContent('Delete account');
    expect(screen.queryByTestId('settings-delete-open')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('reports typing, submitting and cancelling', () => {
    const d = draw({ deleteOpen: true, deletePassword: 'pw' });
    fireEvent.change(field(), { target: { value: 'pw2' } });
    expect(d.setDeletePassword).toHaveBeenCalledExactlyOnceWith('pw2');
    expect(d.setDeleteError).not.toHaveBeenCalled();
    fireEvent.click(confirm());
    expect(d.handleDelete).toHaveBeenCalledTimes(1);
    fireEvent.click(cancel());
    expect(d.cancelDelete).toHaveBeenCalledTimes(1);
    expect(d.handleDelete).toHaveBeenCalledTimes(1);
  });

  it('busy: says Deleting… and marks both buttons busy without disabling them', () => {
    draw({ deleteOpen: true, deletePassword: 'pw', deleting: true });
    expect(confirm()).toHaveTextContent('Deleting…');
    for (const button of [confirm(), cancel()]) {
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).toBeEnabled();
    }
  });

  it('refused password: an alert that describes the invalid field, dropped once it is edited', () => {
    const d = draw({
      deleteOpen: true, deletePassword: 'pw', deleteError: { text: 'No', passwordRefused: true },
    });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('No');
    expect(alert).toHaveAttribute('id', 'e');
    expect(field()).toHaveAttribute('aria-describedby', 'e');
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(field(), { target: { value: 'pw2' } });
    expect(d.setDeleteError).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('another refusal does not mark the field invalid', () => {
    draw({ deleteOpen: true, deletePassword: 'pw', deleteError: { text: 'Later', passwordRefused: false } });
    expect(field()).not.toHaveAttribute('aria-invalid', 'true');
    expect(field()).toHaveAttribute('aria-describedby', 'e');
  });
});
