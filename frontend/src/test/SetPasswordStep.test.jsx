import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import SetPasswordStep from '../components/register/SetPasswordStep.jsx';

const form = (over = {}) => ({
  password: 'Abcdef1!',
  setPassword: vi.fn(),
  confirmPassword: 'Abcdef1!',
  setConfirmPassword: vi.fn(),
  checks: [{ label: 'At least 8 characters', ok: true }],
  allPassed: true,
  submit: vi.fn((event) => event.preventDefault()),
  ...over,
});
const draw = (values, props = {}) => render(
  <SetPasswordStep form={values} verifiedUsername="newuser" error="" loading={false} {...props} />,
);
const button = () => screen.getByTestId('sp-submit');

describe('SetPasswordStep', () => {
  it('draws both fields, reports what is typed and submits', () => {
    const values = form();
    draw(values);

    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'x' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'y' } });
    fireEvent.click(screen.getByRole('button', { name: 'Complete registration' }));

    expect(values.setPassword).toHaveBeenCalledWith('x');
    expect(values.setConfirmPassword).toHaveBeenCalledWith('y');
    expect(values.submit).toHaveBeenCalledTimes(1);
    expect(button()).not.toHaveAttribute('aria-disabled');
    expect(screen.getByTestId('sp-checklist')).toHaveTextContent('At least 8 characters');
  });

  it('files the password under the verified name, inside the form and out of the way', () => {
    draw(form());

    const name = screen.getByTestId('sp-username');
    expect(name).toHaveValue('newuser');
    expect(name).toHaveAttribute('autocomplete', 'username');
    expect(name).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('set-password-form')).toContainElement(name);
  });

  it('puts that name, as a text field, ahead of both password fields, where a manager reads it', () => {
    draw(form());

    const name = screen.getByTestId('sp-username');
    expect(name).toHaveAttribute('type', 'text');
    ['sp-password', 'sp-confirm'].forEach((id) => {
      expect(name.compareDocumentPosition(screen.getByTestId(id))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });
  });

  it('draws no name field when the server sent none', () => {
    render(<SetPasswordStep form={form()} error="" loading={false} />);

    expect(screen.queryByTestId('sp-username')).toBeNull();
  });

  it('cannot send until every rule passes', () => {
    draw(form({ allPassed: false }));

    expect(button()).toBeDisabled();
  });

  it('holds the button, enabled, and the fields while the request is out', () => {
    draw(form({ allPassed: false }), { loading: true });

    expect(button()).toHaveTextContent('Setting up…');
    expect(button()).toBeEnabled();
    expect(button()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('sp-password')).toHaveAttribute('readonly');
    expect(screen.getByTestId('sp-confirm')).toHaveAttribute('readonly');
  });

  it('shows the page’s refusal', () => {
    draw(form(), { error: 'Too common' });

    expect(screen.getByRole('alert')).toHaveTextContent('Too common');
  });
});
