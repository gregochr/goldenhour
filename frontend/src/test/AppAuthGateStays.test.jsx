import React, { act } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import App from '../App.jsx';
import { resetLinkTokenForTests } from '../utils/oneTimeLinkToken.js';
import { resetInviteTokenForTests } from '../utils/inviteLinkToken.js';

/**
 * The paths of `AuthGate` that stay in `App.jsx` when its link-token state moves to
 * `hooks/useAuthLinkTokens.js` (shell-app-split-plan.md, step A3): the verify-mode "Request a new
 * verification email" Back, the sign-in page's "Create one" link and its Back, and the must-change-password
 * page. Written against the code before the move so
 * App.jsx's own coverage floor holds as its covered lines leave. Only `authApi` is mocked; the real
 * `AuthProvider` and `AuthGate` run, seeded through localStorage and the address bar.
 */

vi.mock('../api/authApi.js', () => ({
  verifyEmail: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  refreshAccessToken: vi.fn(),
  register: vi.fn(),
  resendVerification: vi.fn(),
}));

import { verifyEmail } from '../api/authApi.js';

describe('App — AuthGate paths that stay in App.jsx', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    resetLinkTokenForTests();
    resetInviteTokenForTests();
    localStorage.clear();
    verifyEmail.mockReset();
  });

  afterEach(() => {
    cleanup();
    window.history.replaceState(null, '', '/');
    localStorage.clear();
  });

  it('a failed verification link: "Back to sign in" returns to sign-in and the address to /', async () => {
    verifyEmail.mockRejectedValue({ response: { data: { error: 'Link expired' } } });
    window.history.pushState({}, '', '/verify?token=vtok');
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Back to sign in' }));

    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByTestId('verify-step')).not.toBeInTheDocument();
    expect(screen.queryByTestId('register-form')).not.toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
    expect(verifyEmail).toHaveBeenCalledTimes(1);
    expect(verifyEmail).toHaveBeenCalledWith('vtok');
  });

  it('the sign-in page\'s "Create one" link opens registration, and its Back to sign in returns', async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: "Don't have an account? Create one" }));
    expect(await screen.findByTestId('register-form')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Already have an account? Sign in' }));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByTestId('register-form')).not.toBeInTheDocument();
  });

  it('a signed-in reader flagged must-change-password gets the change-password page, not the app', async () => {
    localStorage.setItem('goldenhour_token', 'old-access');
    localStorage.setItem('goldenhour_refresh', 'old-refresh');
    localStorage.setItem('goldenhour_role', 'PRO_USER');
    localStorage.setItem('goldenhour_must_change', 'true');
    render(<App />);

    expect(await screen.findByRole('heading', { level: 2, name: 'Change your password' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set new password' })).toBeInTheDocument();
    expect(screen.queryByTestId('window-first-shell')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
  });

  it('a new link pasted over a dead one is verified, and its token leaves the address', async () => {
    verifyEmail.mockRejectedValueOnce({ response: { data: { error: 'Link expired' } } });
    verifyEmail.mockResolvedValueOnce({ setupToken: 'setup' });
    window.history.pushState({}, '', '/verify#token=old');
    render(<App />);
    await screen.findByTestId('verify-error');

    act(() => {
      window.history.pushState({}, '', '/verify#token=new');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });

    expect(await screen.findByTestId('set-password-form')).toBeInTheDocument();
    expect(verifyEmail).toHaveBeenLastCalledWith('new');
    expect(window.location.hash).toBe('');
  });
});
