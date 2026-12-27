import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import RegisterPage from '../components/RegisterPage.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';
import * as AuthApi from '../api/authApi.js';
import * as SettingsApi from '../api/settingsApi.js';
import { makeState } from './subRegionFixtures.js';

vi.mock('../api/authApi.js');
vi.mock('../api/settingsApi.js');
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn(), saveSubRegions: vi.fn() }));

import { getSubRegions } from '../api/subRegionApi.js';

const SESSION = {
  accessToken: 'new-access', refreshToken: 'new-refresh', role: 'LITE_USER', username: 'newuser',
};

/** A Turnstile that records every widget's options and answers none of them on its own. */
function installCapturingTurnstile() {
  const widgets = [];
  window.turnstile = {
    render: vi.fn((_container, opts) => {
      widgets.push(opts);
      return `widget-${widgets.length}`;
    }),
    remove: vi.fn(),
    reset: vi.fn(),
  };
  return widgets;
}

const renderPage = (props = {}, options = undefined) => render(
  <AuthProvider>
    <RegisterPage onBackToLogin={vi.fn()} {...props} />
  </AuthProvider>,
  options,
);

/** Types a valid registration into the form. */
function fillForm() {
  fireEvent.change(screen.getByTestId('reg-username'), { target: { value: 'newuser' } });
  fireEvent.change(screen.getByTestId('reg-email'), { target: { value: 'new@example.com' } });
  fireEvent.click(screen.getByTestId('reg-terms-accepted'));
}

/** Answers the newest Turnstile widget with a token. */
function answer(widgets, index, token) {
  act(() => { widgets[index].callback(token); });
}

describe('RegisterPage branches', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    SettingsApi.markPostcodePromptDismissed.mockResolvedValue({});
  });

  afterEach(() => {
    delete window.turnstile;
    vi.useRealTimers();
    localStorage.clear();
  });

  describe('the registration form and its challenge', () => {
    it('refuses to submit before the challenge has produced a token', () => {
      installCapturingTurnstile();
      renderPage();
      fillForm();
      expect(screen.getByTestId('reg-submit')).toBeDisabled();
      fireEvent.submit(screen.getByTestId('register-form'));
      expect(screen.getByTestId('reg-error')).toHaveTextContent('Please complete the verification challenge.');
      expect(AuthApi.register).not.toHaveBeenCalled();
    });

    it('takes the token back when the challenge expires', () => {
      const widgets = installCapturingTurnstile();
      renderPage();
      fillForm();
      answer(widgets, 0, 'reg-token');
      expect(screen.getByTestId('reg-submit')).toBeEnabled();
      act(() => { widgets[0]['expired-callback'](); });
      expect(screen.getByTestId('reg-submit')).toBeDisabled();
    });

    it('shows the generic message when registration fails without a server sentence', async () => {
      const widgets = installCapturingTurnstile();
      AuthApi.register.mockRejectedValue(new Error('network'));
      renderPage();
      fillForm();
      answer(widgets, 0, 'reg-token');
      fireEvent.click(screen.getByTestId('reg-submit'));
      expect(await screen.findByTestId('reg-error')).toHaveTextContent('Registration failed. Please try again.');
      // the spent token is gone and a fresh widget was mounted
      expect(screen.getByTestId('reg-submit')).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(screen.getByTestId('reg-submit'));
      fireEvent.submit(screen.getByTestId('register-form'));
      expect(AuthApi.register).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('reg-error')).toHaveTextContent('Registration failed. Please try again.');
      await waitFor(() => expect(widgets.length).toBe(2));
    });
  });

  describe('the waitlist step', () => {
    async function toWaitlist(widgets) {
      AuthApi.register.mockRejectedValue({ response: { status: 403, data: { error: 'full' } } });
      renderPage();
      fillForm();
      answer(widgets, 0, 'reg-token');
      fireEvent.click(screen.getByTestId('reg-submit'));
      await screen.findByTestId('waitlist-step');
      // The waitlist widget renders from TurnstileWidget's useEffect, which can flush after the commit
      // findByTestId saw; until it has, widgets[1] does not exist and widgets[0] is the unmounted one.
      await waitFor(() => expect(widgets.length).toBe(2));
    }

    it('lets the reader edit the email, drops the token on expiry, and speaks a generic failure', async () => {
      const widgets = installCapturingTurnstile();
      AuthApi.submitWaitlist.mockRejectedValue(new Error('boom'));
      await toWaitlist(widgets);
      const waitlistWidget = 1;

      fireEvent.change(screen.getByTestId('waitlist-email'), { target: { value: 'other@example.com' } });
      expect(screen.getByTestId('waitlist-email')).toHaveValue('other@example.com');

      answer(widgets, waitlistWidget, 'wl-token');
      expect(screen.getByTestId('waitlist-submit')).toBeEnabled();
      act(() => { widgets[waitlistWidget]['expired-callback'](); });
      expect(screen.getByTestId('waitlist-submit')).toBeDisabled();

      answer(widgets, waitlistWidget, 'wl-token-2');
      fireEvent.click(screen.getByTestId('waitlist-submit'));
      await waitFor(() => expect(AuthApi.submitWaitlist).toHaveBeenCalledWith('other@example.com', 'wl-token-2'));
      expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    });
  });

  describe('check your email: resending', () => {
    async function toCheckEmail(props) {
      const widgets = installCapturingTurnstile();
      AuthApi.register.mockResolvedValue({});
      renderPage(props);
      fillForm();
      answer(widgets, 0, 'reg-token');
      fireEvent.click(screen.getByTestId('reg-submit'));
      await screen.findByTestId('check-email');
    }

    it('goes to sign in from the page itself', async () => {
      const onBackToLogin = vi.fn();
      await toCheckEmail({ onBackToLogin });

      fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));

      expect(onBackToLogin).toHaveBeenCalledTimes(1);
    });

    it('starts a cooldown that counts down second by second', async () => {
      await toCheckEmail();
      AuthApi.resendVerification.mockResolvedValue({});
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      fireEvent.click(screen.getByTestId('resend-button'));
      await act(async () => { await Promise.resolve(); });
      expect(AuthApi.resendVerification).toHaveBeenCalledWith('new@example.com');
      expect(screen.getByTestId('resend-button')).toHaveTextContent('Resend in 60s');
      expect(screen.getByTestId('resend-button')).toHaveAttribute('aria-disabled', 'true');
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(screen.getByTestId('resend-button')).toHaveTextContent('Resend in 59s');
    });

    it('asks the reader to wait on a 429, and starts the cooldown anyway', async () => {
      await toCheckEmail();
      AuthApi.resendVerification.mockRejectedValue({ response: { status: 429 } });
      fireEvent.click(screen.getByTestId('resend-button'));
      expect(await screen.findByTestId('resend-error')).toHaveTextContent('Too many requests. Please wait before trying again.');
      expect(screen.getByTestId('resend-button')).toHaveTextContent('Resend in 60s');
    });

    it('shows the server sentence for another failure, else a generic one', async () => {
      await toCheckEmail();
      AuthApi.resendVerification.mockRejectedValueOnce({ response: { status: 500, data: { error: 'Mail is down' } } });
      fireEvent.click(screen.getByTestId('resend-button'));
      expect(await screen.findByTestId('resend-error')).toHaveTextContent('Mail is down');
      expect(screen.getByTestId('resend-button')).not.toHaveAttribute('aria-disabled');

      AuthApi.resendVerification.mockRejectedValueOnce(new Error('network'));
      fireEvent.click(screen.getByTestId('resend-button'));
      await waitFor(() => expect(screen.getByTestId('resend-error')).toHaveTextContent('We couldn\'t send the email. Please try again.'));
    });
  });

  describe('the emailed link and the password', () => {
    it('shows the generic message when verification fails without a server sentence', async () => {
      AuthApi.verifyEmail.mockRejectedValue({});
      renderPage({ verifyToken: 'tok' });
      expect(await screen.findByTestId('verify-error')).toHaveTextContent(
        'Verification failed. The link may be invalid or expired.',
      );
    });

    it('carries on when verification returns no setup token, and sets the password with none', async () => {
      const user = userEvent.setup();
      AuthApi.verifyEmail.mockResolvedValue(undefined);
      AuthApi.setPasswordForNewUser.mockResolvedValue(SESSION);
      renderPage({ verifyToken: 'tok' });
      await screen.findByTestId('set-password-form');
      await user.type(screen.getByTestId('sp-password'), 'Abcdef1!');
      await user.type(screen.getByTestId('sp-confirm'), 'Abcdef1!');
      await user.click(screen.getByTestId('sp-submit'));
      await screen.findByTestId('home-step');
      expect(AuthApi.setPasswordForNewUser).toHaveBeenCalledWith(null, 'Abcdef1!');
    });

    it('does nothing when the form is submitted before every password rule passes', async () => {
      AuthApi.verifyEmail.mockResolvedValue({ setupToken: 'setup-tok' });
      renderPage({ verifyToken: 'tok' });
      const form = await screen.findByTestId('set-password-form');
      fireEvent.change(screen.getByTestId('sp-password'), { target: { value: 'weak' } });
      fireEvent.submit(form);
      expect(AuthApi.setPasswordForNewUser).not.toHaveBeenCalled();
      expect(screen.queryByTestId('sp-error')).not.toBeInTheDocument();
    });

    it('shows the generic message when setting the password fails without a server sentence', async () => {
      const user = userEvent.setup();
      AuthApi.verifyEmail.mockResolvedValue({ setupToken: 'setup-tok' });
      AuthApi.setPasswordForNewUser.mockRejectedValue(new Error('network'));
      renderPage({ verifyToken: 'tok' });
      await screen.findByTestId('set-password-form');
      await user.type(screen.getByTestId('sp-password'), 'Abcdef1!');
      await user.type(screen.getByTestId('sp-confirm'), 'Abcdef1!');
      await user.click(screen.getByTestId('sp-submit'));
      expect(await screen.findByTestId('sp-error')).toHaveTextContent('Failed to set password. Please try again.');
    });
  });

  describe('the sub-region step', () => {
    it('opens on the places the reader already holds, not on the suggestions', async () => {
      const user = userEvent.setup();
      AuthApi.verifyEmail.mockResolvedValue({ setupToken: 'setup-tok' });
      AuthApi.setPasswordForNewUser.mockResolvedValue(SESSION);
      getSubRegions.mockResolvedValue(makeState({ picks: [12, 13], suggested: [10], status: 'FREE_UNTIL' }));
      renderPage({ verifyToken: 'tok' });
      await screen.findByTestId('set-password-form');
      await user.type(screen.getByTestId('sp-password'), 'Abcdef1!');
      await user.type(screen.getByTestId('sp-confirm'), 'Abcdef1!');
      await user.click(screen.getByTestId('sp-submit'));
      await screen.findByTestId('home-step');
      await user.click(screen.getByTestId('home-secondary'));
      await screen.findByTestId('sub-regions-step');
      expect(screen.getByRole('checkbox', { name: /Alnwick/ })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: /Newcastle/ })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: /Berwick/ })).not.toBeChecked();
    });
  });

  describe('the waitlist email field', () => {
    it('is labelled Email and offers the reader\'s own address', async () => {
      const widgets = installCapturingTurnstile();
      AuthApi.register.mockRejectedValue({ response: { status: 403 } });
      renderPage();
      fillForm();
      answer(widgets, 0, 'reg-token');
      fireEvent.click(screen.getByTestId('reg-submit'));

      await screen.findByTestId('waitlist-step');
      const field = screen.getByRole('textbox', { name: 'Email' });

      expect(field).toBe(screen.getByTestId('waitlist-email'));
      expect(field).toHaveAttribute('autocomplete', 'email');
    });
  });

  /** From a filled, answered form that will be refused as full, to a waitlist step ready to send. */
  async function sendIntoWaitlist(widgets) {
    fireEvent.click(screen.getByTestId('reg-submit'));
    await waitFor(() => expect(widgets.length).toBe(2));
    answer(widgets, 1, 'wl-token');
  }

  /** The set-password step with both fields filled with a password that passes; returns the form. */
  async function fillPasswords() {
    renderPage({ verifyToken: 'tok' });
    const form = await screen.findByTestId('set-password-form');
    fireEvent.change(screen.getByTestId('sp-password'), { target: { value: 'Abcdef1!' } });
    fireEvent.change(screen.getByTestId('sp-confirm'), { target: { value: 'Abcdef1!' } });
    return form;
  }

  describe('busy buttons keep their place', () => {
    const never = () => new Promise(() => {});
    /** Held, but not `disabled`: a browser drops focus from a focused button that becomes `disabled`. */
    const expectHeld = (testId) => {
      expect(screen.getByTestId(testId)).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByTestId(testId)).not.toBeDisabled();
    };
    const toForm = () => {
      const widgets = installCapturingTurnstile();
      renderPage();
      fillForm();
      answer(widgets, 0, 'reg-token');
      return widgets;
    };

    it('sends one resend for two presses, and none during the cooldown, without disabling the button', async () => {
      AuthApi.register.mockResolvedValue({});
      let land;
      AuthApi.resendVerification.mockReturnValue(new Promise((resolve) => { land = resolve; }));
      toForm();
      fireEvent.click(screen.getByTestId('reg-submit'));
      const button = await screen.findByTestId('resend-button');

      fireEvent.click(button);
      fireEvent.click(button);
      expectHeld('resend-button');
      await act(async () => { land({}); });
      fireEvent.click(button);

      expect(AuthApi.resendVerification).toHaveBeenCalledTimes(1);
      expectHeld('resend-button');
      // The count on screen changes every second; the name a screen reader is following does not.
      expect(screen.getByTestId('resend-button')).toHaveTextContent('Resend in 60s');
      expect(screen.getByTestId('resend-button')).toHaveAccessibleName('Resend in a moment');
    });

    it('holds Create account while its request is out, and sends one', () => {
      AuthApi.register.mockImplementation(never);
      toForm();

      fireEvent.click(screen.getByTestId('reg-submit'));
      expectHeld('reg-submit');
      fireEvent.submit(screen.getByTestId('register-form'));

      expect(AuthApi.register).toHaveBeenCalledTimes(1);
    });

    it('frees Create account once the fresh challenge answers after a refusal', async () => {
      AuthApi.register.mockRejectedValue(new Error('network'));
      const widgets = toForm();
      fireEvent.click(screen.getByTestId('reg-submit'));
      await screen.findByTestId('reg-error');
      await waitFor(() => expect(widgets.length).toBe(2));
      expectHeld('reg-submit');

      answer(widgets, 1, 'reg-token-2');

      expect(screen.getByTestId('reg-submit')).not.toHaveAttribute('aria-disabled');
      expect(screen.getByTestId('reg-submit')).toBeEnabled();
    });

    it('holds Notify me while its request is out and after it is refused', async () => {
      AuthApi.register.mockRejectedValue({ response: { status: 403 } });
      let refuse;
      AuthApi.submitWaitlist.mockReturnValue(new Promise((_, reject) => { refuse = reject; }));
      const widgets = toForm();
      await sendIntoWaitlist(widgets);

      fireEvent.click(screen.getByTestId('waitlist-submit'));
      expectHeld('waitlist-submit');
      fireEvent.submit(screen.getByTestId('waitlist-submit').closest('form'));
      await act(async () => { refuse(new Error('boom')); });
      expectHeld('waitlist-submit');
      fireEvent.click(screen.getByTestId('waitlist-submit'));
      expect(screen.getByTestId('waitlist-error')).toHaveTextContent('Something went wrong. Please try again.');

      expect(AuthApi.submitWaitlist).toHaveBeenCalledTimes(1);
    });

    it('holds Complete registration while its request is out, and sends one', async () => {
      AuthApi.verifyEmail.mockResolvedValue({ setupToken: 'setup-tok' });
      AuthApi.setPasswordForNewUser.mockImplementation(never);
      const form = await fillPasswords();

      fireEvent.click(screen.getByTestId('sp-submit'));
      expectHeld('sp-submit');
      fireEvent.submit(form);

      expect(AuthApi.setPasswordForNewUser).toHaveBeenCalledTimes(1);
    });
  });

  describe('the username a password manager files the new password under', () => {
    const passwordStep = async (verified) => {
      AuthApi.verifyEmail.mockResolvedValue(verified);
      renderPage({ verifyToken: 'tok' });
      return screen.findByTestId('set-password-form');
    };

    it('is in the set-password form, filled, out of the tab order and unannounced', async () => {
      const form = await passwordStep({ setupToken: 'setup-tok', username: 'newuser' });

      const field = screen.getByTestId('sp-username');
      expect(form).toContainElement(field);
      expect(field).toHaveValue('newuser');
      expect(field).toHaveAttribute('autocomplete', 'username');
      expect(field).toHaveAttribute('name', 'username');
      expect(field).toHaveClass('sr-only');
      expect(field).toHaveAttribute('tabindex', '-1');
      expect(field).toHaveAttribute('aria-hidden', 'true');
      expect(field).toHaveAttribute('readonly');
      expect(field).not.toHaveAttribute('hidden');
      expect(screen.queryByRole('textbox')).toBeNull();
    });

    it('is left out when the server sends none', async () => {
      await passwordStep({ setupToken: 'setup-tok' });

      expect(screen.queryByTestId('sp-username')).toBeNull();
    });
  });

  describe('busy fields keep their place', () => {
    const never = () => new Promise(() => {});
    /** Held still but not `disabled`, which would drop the focus of a reader who pressed Enter in it. */
    const expectHeld = (testId) => {
      expect(screen.getByTestId(testId)).toHaveAttribute('readonly');
      expect(screen.getByTestId(testId)).not.toBeDisabled();
    };

    it('holds the registration fields and ticks while the account is being created', () => {
      AuthApi.register.mockImplementation(never);
      const widgets = installCapturingTurnstile();
      renderPage();
      fillForm();
      answer(widgets, 0, 'reg-token');

      fireEvent.click(screen.getByTestId('reg-submit'));
      expectHeld('reg-email');
      expectHeld('reg-username');
      for (const [testId, checked] of [['reg-terms-accepted', true], ['reg-marketing-opt-in', false]]) {
        const box = screen.getByTestId(testId);
        fireEvent.click(box);
        expect(box).toHaveAttribute('aria-disabled', 'true');
        expect(box).not.toBeDisabled();
        expect(box.checked).toBe(checked);
      }
    });

    it('holds the waitlist email while it is being sent', async () => {
      AuthApi.register.mockRejectedValue({ response: { status: 403 } });
      AuthApi.submitWaitlist.mockImplementation(never);
      const widgets = installCapturingTurnstile();
      renderPage();
      fillForm();
      answer(widgets, 0, 'reg-token');
      await sendIntoWaitlist(widgets);

      fireEvent.click(screen.getByTestId('waitlist-submit'));

      expectHeld('waitlist-email');
    });

    it('holds both password fields while the password is being set', async () => {
      AuthApi.verifyEmail.mockResolvedValue({ setupToken: 'setup-tok' });
      AuthApi.setPasswordForNewUser.mockImplementation(never);
      await fillPasswords();

      fireEvent.click(screen.getByTestId('sp-submit'));

      expectHeld('sp-password');
      expectHeld('sp-confirm');
    });
  });

  describe('the waitlist step stays mounted through a refusal', () => {
    it('keeps the same step, field and button, and the field keeps focus', async () => {
      const widgets = installCapturingTurnstile();
      AuthApi.register.mockRejectedValue({ response: { status: 403 } });
      AuthApi.submitWaitlist.mockRejectedValue({ response: { data: { error: 'Not just now.' } } });
      renderPage();
      fillForm();
      answer(widgets, 0, 'reg-token');
      await sendIntoWaitlist(widgets);
      const nodes = () => ['waitlist-step', 'waitlist-email', 'waitlist-submit'].map((id) => screen.getByTestId(id));
      const before = nodes();
      before[1].focus();

      fireEvent.submit(before[1].closest('form'));
      expect(await screen.findByTestId('waitlist-error')).toHaveTextContent('Not just now.');

      nodes().forEach((node, i) => expect(node).toBe(before[i]));
      expect(before[1]).toHaveFocus();
    });
  });

  describe('the registration form stays mounted through a refusal', () => {
    const ids = [
      'register-form', 'reg-email', 'reg-username', 'reg-terms-accepted', 'reg-marketing-opt-in', 'reg-submit',
    ];

    it('keeps the same form, fields, ticks and button, and the field keeps focus', async () => {
      const widgets = installCapturingTurnstile();
      AuthApi.register.mockRejectedValue({ response: { data: { error: 'That username is taken' } } });
      renderPage();
      fillForm();
      answer(widgets, 0, 'reg-token');
      const before = ids.map((id) => screen.getByTestId(id));
      before[2].focus();

      fireEvent.submit(before[0]);
      expect(await screen.findByTestId('reg-error')).toHaveTextContent('That username is taken');

      ids.forEach((id, i) => expect(screen.getByTestId(id)).toBe(before[i]));
      expect(before[2]).toHaveFocus();
    });

    it('names both fields to a password manager', () => {
      installCapturingTurnstile();
      renderPage();

      expect(screen.getByTestId('reg-email')).toHaveAttribute('autocomplete', 'email');
      expect(screen.getByTestId('reg-username')).toHaveAttribute('autocomplete', 'username');
    });
  });

  describe('the verify and password steps across re-renders', () => {
    const ids = ['set-password-form', 'sp-username', 'sp-password', 'sp-confirm', 'sp-submit'];
    const page = (onBackToLogin) => (
      <AuthProvider>
        <RegisterPage verifyToken="tok" onBackToLogin={onBackToLogin} />
      </AuthProvider>
    );

    beforeEach(() => {
      AuthApi.verifyEmail.mockResolvedValue({ setupToken: 'setup', username: 'newuser' });
    });

    it('says it is verifying while the link is checked', () => {
      AuthApi.verifyEmail.mockReturnValue(new Promise(() => {}));

      render(page(vi.fn()));

      expect(screen.getByTestId('verify-step')).toHaveTextContent('Verifying your email…');
    });

    it('verifies the link once, however often the parent hands down a new way back', async () => {
      const { rerender } = render(page(vi.fn()));
      await screen.findByTestId('set-password-form');

      rerender(page(vi.fn()));
      rerender(page(vi.fn()));

      expect(AuthApi.verifyEmail).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('set-password-form')).toBeInTheDocument();
    });

    it('keeps the same form, fields and button through a refusal, and the field keeps focus', async () => {
      AuthApi.setPasswordForNewUser.mockRejectedValue({ response: { data: { error: 'Too common' } } });
      render(page(vi.fn()));
      await screen.findByTestId('set-password-form');
      fireEvent.change(screen.getByTestId('sp-password'), { target: { value: 'Abcdef1!' } });
      fireEvent.change(screen.getByTestId('sp-confirm'), { target: { value: 'Abcdef1!' } });
      const before = ids.map((id) => screen.getByTestId(id));
      before[3].focus();

      fireEvent.submit(before[0]);
      expect(await screen.findByTestId('sp-error')).toHaveTextContent('Too common');

      ids.forEach((id, i) => expect(screen.getByTestId(id)).toBe(before[i]));
      expect(before[3]).toHaveFocus();
    });

    it('asks a password manager for a new password in both fields', async () => {
      render(page(vi.fn()));
      await screen.findByTestId('set-password-form');

      expect(screen.getByTestId('sp-password')).toHaveAttribute('autocomplete', 'new-password');
      expect(screen.getByTestId('sp-confirm')).toHaveAttribute('autocomplete', 'new-password');
    });
  });

  describe('the Resend button stays mounted once the cooldown starts', () => {
    it('is the same button, still focused', async () => {
      const widgets = installCapturingTurnstile();
      AuthApi.register.mockResolvedValue({});
      AuthApi.resendVerification.mockResolvedValue({});
      renderPage();
      fillForm();
      answer(widgets, 0, 'reg-token');
      fireEvent.click(screen.getByTestId('reg-submit'));
      await screen.findByTestId('check-email');
      const button = screen.getByTestId('resend-button');
      button.focus();

      fireEvent.click(button);
      await waitFor(() => expect(button).toHaveTextContent('Resend in 60s'));

      expect(screen.getByTestId('resend-button')).toBe(button);
      expect(button).toHaveFocus();
      expect(button).toHaveAccessibleName('Resend in a moment');
    });
  });

  describe('a duplicate verify that fails late', () => {
    it('leaves the pressed password button held, so a second press sends nothing', async () => {
      const user = userEvent.setup();
      let refuse;
      AuthApi.verifyEmail
        .mockResolvedValueOnce({ setupToken: 'setup-tok' })
        .mockReturnValueOnce(new Promise((_resolve, reject) => { refuse = reject; }));
      AuthApi.setPasswordForNewUser.mockReturnValue(new Promise(() => {}));
      renderPage({ verifyToken: 'tok' }, { reactStrictMode: true });
      await screen.findByTestId('set-password-form');
      for (const id of ['sp-password', 'sp-confirm']) {
        fireEvent.change(screen.getByTestId(id), { target: { value: 'Abcdef1!' } });
      }
      await user.click(screen.getByTestId('sp-submit'));

      await act(async () => refuse(new Error('already used')));

      expect(screen.getByTestId('sp-submit')).toHaveAttribute('aria-disabled', 'true');
      await user.click(screen.getByTestId('sp-submit'));
      expect(AuthApi.setPasswordForNewUser).toHaveBeenCalledTimes(1);
    });
  });
});
