import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import VerifyStep from '../components/register/VerifyStep.jsx';
import { resendVerification } from '../api/authApi.js';

vi.mock('../api/authApi.js', () => ({ resendVerification: vi.fn() }));

/** The one sentence, whatever the address: it must not say whether an account exists. */
const SENT = 'If that address has a registration waiting to be verified, we have emailed it a verification link. '
  + 'Use the newest one, and check your spam folder. If nothing arrives within 15 minutes, send it again.';
const FAILED = 'We couldn\'t send the email. Please try again.';

const back = vi.fn();
const expired = () => render(<VerifyStep loading={false} error="Link expired" onBackToLogin={back} />);
const field = () => screen.getByLabelText('Email');
const send = () => screen.getByTestId('request-link-submit');
const said = () => screen.getByRole('status');
const type = (value) => fireEvent.change(field(), { target: { value } });
const press = () => act(async () => { fireEvent.click(send()); });
function waitTheMinute() {
  for (let second = 0; second < 60; second += 1) {
    act(() => { vi.advanceTimersByTime(1000); });
  }
}

describe('asking for a new verification link', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resendVerification.mockResolvedValue({ message: 'server wording' });
  });

  afterEach(() => vi.useRealTimers());

  it('asks for the address in a labelled field, and says nothing yet', () => {
    expired();

    expect(field()).toHaveAttribute('type', 'email');
    expect(field()).toHaveAttribute('autocomplete', 'email');
    expect(field()).toBeRequired();
    expect(send()).toHaveTextContent('Send a new verification email');
    expect(said()).toHaveTextContent('');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(resendVerification).not.toHaveBeenCalled();
  });

  it('sends to the typed address on Enter and gives the neutral sentence', async () => {
    const user = userEvent.setup();
    expired();

    await user.type(field(), 'new@example.com{Enter}');

    expect(resendVerification).toHaveBeenCalledWith('new@example.com');
    expect(said()).toHaveTextContent(SENT);
    expect(said()).not.toHaveClass('sr-only');
    expect(send()).toHaveClass('aria-disabled:opacity-40');
    expect(send()).toHaveTextContent('Send again in 60s');
    expect(send()).toHaveAccessibleName('Send again in a moment');
    expect(field()).toHaveFocus();
  });

  it('answers a spent budget with the same sentence, since only a real account can have one', async () => {
    const user = userEvent.setup();
    resendVerification.mockRejectedValue({ response: { status: 429, data: { error: 'Too many' } } });
    expired();

    await user.type(field(), 'new@example.com{Enter}');

    expect(said()).toHaveTextContent(SENT);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(send()).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows any other failure as an alert, promises nothing and lets the reader try again', async () => {
    const user = userEvent.setup();
    resendVerification.mockRejectedValueOnce(new Error('offline'));
    expired();

    await user.type(field(), 'new@example.com{Enter}');

    expect(screen.getByRole('alert')).toHaveTextContent(FAILED);
    expect(said()).toHaveTextContent('');
    await user.click(send());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(said()).toHaveTextContent(SENT);
  });

  it('holds the field and the button while sending, without dropping focus, and sends once', async () => {
    const user = userEvent.setup();
    let answer;
    resendVerification.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    expired();
    await user.type(field(), 'new@example.com');

    await user.dblClick(send());

    expect(resendVerification).toHaveBeenCalledTimes(1);
    expect(send()).toHaveTextContent('Sending…');
    expect(send()).toHaveAttribute('aria-disabled', 'true');
    expect(send()).toHaveFocus();
    expect(field()).toHaveAttribute('readonly');
    await act(async () => answer({}));
    expect(field()).not.toHaveAttribute('readonly');
  });

  it('takes the sentence away as soon as another send is accepted, and not for a refused press', async () => {
    vi.useFakeTimers();
    expired();
    type('one@example.com');
    await press();
    await press();
    expect(said()).toHaveTextContent(SENT);
    waitTheMinute();
    resendVerification.mockRejectedValueOnce(new Error('offline'));
    await press();
    expect(said()).toHaveTextContent('');
    resendVerification.mockReturnValue(new Promise(() => {}));

    await press();

    expect(send()).toHaveTextContent('Sending…');
    expect(said()).toHaveTextContent('');
  });

  it('holds the minute only for the address it sent to, so a corrected one goes at once', async () => {
    const user = userEvent.setup();
    expired();
    await user.type(field(), 'typo@example.com{Enter}');
    type('right@example.com');
    expect(said()).toHaveTextContent('');
    expect(send()).not.toHaveAttribute('aria-disabled');
    expect(send()).toHaveTextContent('Send a new verification email');

    await user.type(field(), '{Enter}');

    expect(resendVerification.mock.calls).toEqual([['typo@example.com'], ['right@example.com']]);
    expect(send()).toHaveAttribute('aria-disabled', 'true');
  });

  it('holds the sent address again when the reader goes back to it, until its minute is up', async () => {
    vi.useFakeTimers();
    expired();
    type('one@example.com');
    await press();
    type('two@example.com');
    type(' one@example.com ');

    await press();

    expect(send()).toHaveTextContent('Send again in 60s');
    expect(resendVerification).toHaveBeenCalledTimes(1);
    waitTheMinute();
    await press();
    expect(resendVerification).toHaveBeenCalledTimes(2);
    expect(said()).toHaveTextContent(SENT);
  });

  it('never lets the browser submit the form itself, which would reload the page', async () => {
    expired();

    let left;
    await act(async () => { left = fireEvent.submit(screen.getByTestId('request-link-form')); });

    expect(left).toBe(false);
  });

  it('keeps the way back to sign in', () => {
    expired();

    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));

    expect(back).toHaveBeenCalledTimes(1);
  });
});
