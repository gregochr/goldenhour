import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import CheckEmailStep from '../components/register/CheckEmailStep.jsx';

const draw = (resend = {}, props = {}) => {
  const resendState = {
    resending: false, cooldown: 0, resend: vi.fn(), ...resend,
  };
  const back = vi.fn();
  render(<CheckEmailStep email="a@b.co" error="" resendState={resendState} onBackToLogin={back} {...props} />);
  return { resendState, back };
};
const button = () => screen.getByTestId('resend-button');

describe('CheckEmailStep', () => {
  it('names the address, offers Resend and the way back', () => {
    const { resendState, back } = draw();

    fireEvent.click(screen.getByRole('button', { name: 'Resend verification email' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));

    expect(screen.getByTestId('check-email')).toHaveTextContent('a@b.co');
    expect(resendState.resend).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledTimes(1);
    expect(button()).not.toHaveAttribute('aria-disabled');
    expect(button()).not.toHaveAttribute('aria-label');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('holds the button while the request is out', () => {
    draw({ resending: true });

    expect(button()).toHaveAttribute('aria-disabled', 'true');
    expect(button()).toBeEnabled();
    expect(button()).not.toHaveAttribute('aria-label');
  });

  it('shows the count, under a name that does not change with it', () => {
    draw({ cooldown: 42 });

    expect(button()).toHaveTextContent('Resend in 42s');
    expect(button()).toHaveAccessibleName('Resend in a moment');
    expect(button()).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows the page’s refusal', () => {
    draw({}, { error: 'Too many requests.' });

    expect(screen.getByRole('alert')).toHaveTextContent('Too many requests.');
  });
});
