import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import VerifyStep from '../components/register/VerifyStep.jsx';
import { resendVerification } from '../api/authApi.js';

vi.mock('../api/authApi.js', () => ({ resendVerification: vi.fn() }));

/** The one sentence, whatever the address: it must not say whether an account exists. */
const SENT = 'If that address has a registration waiting to be verified, we have emailed it a verification link. '
  + 'Check your inbox and spam folder.';

const back = vi.fn();
const expired = () => render(<VerifyStep loading={false} error="Link expired" onBackToLogin={back} />);
const field = () => screen.getByLabelText('Email');
const send = () => screen.getByTestId('request-link-submit');
const said = () => screen.getByRole('status');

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

    expect(screen.getByRole('alert')).toHaveTextContent('Failed to resend. Please try again.');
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

  it('drops the sentence when the address is edited, and sends again only after the minute', async () => {
    vi.useFakeTimers();
    expired();
    fireEvent.change(field(), { target: { value: 'one@example.com' } });
    await act(async () => { fireEvent.click(send()); });
    fireEvent.change(field(), { target: { value: 'two@example.com' } });
    expect(said()).toHaveTextContent('');

    await act(async () => { fireEvent.click(send()); });
    expect(resendVerification).toHaveBeenCalledTimes(1);
    for (let second = 0; second < 60; second += 1) {
      act(() => { vi.advanceTimersByTime(1000); });
    }
    await act(async () => { fireEvent.click(send()); });

    expect(resendVerification).toHaveBeenLastCalledWith('two@example.com');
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
