/**
 * What the password forms must not do with a secret: change a password on its way to the server, or keep a
 * password or a link token anywhere it can be read back, and leave the reset link in the history.
 */
import React, { useState } from 'react';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import LoginPage from '../components/LoginPage.jsx';
import ChangePasswordPage from '../components/ChangePasswordPage.jsx';
import ResetPasswordPage from '../components/auth/ResetPasswordPage.jsx';
import SetPasswordStep from '../components/register/SetPasswordStep.jsx';
import useSetPassword from '../hooks/useSetPassword.js';
import { AuthProvider } from '../context/AuthContext.jsx';
import * as AuthApi from '../api/authApi.js';

vi.mock('../api/authApi.js');

/** Spaces at both ends: they are part of the password. */
const PASSWORD = ' Zq9-new-secret ';
const TEMPORARY = ' Kx7-old-secret ';
const LINK_TOKEN = 'link-token-5f3a9c';
const SESSION = { accessToken: 'access', refreshToken: 'refresh', role: 'PRO_USER', username: 'jane' };

/** The registration page's password step, with the page state its hook borrows. */
function SetPassword() {
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const form = useSetPassword({
    setupToken: LINK_TOKEN, loading, setError, setLoading, setStep: () => {},
    completeRegistration: () => {}, savingRef: { current: false },
  });
  return <SetPasswordStep form={form} error={error} loading={loading} />;
}

const type = (testId, value) => fireEvent.change(screen.getByTestId(testId), { target: { value } });

const FORMS = [
  {
    name: 'sign-in',
    element: () => <LoginPage />,
    api: 'login',
    submit: 'login-submit',
    fill: () => { type('login-username', 'jane'); type('login-password', PASSWORD); },
    sent: ['jane', PASSWORD, 'check-token'],
    secrets: [PASSWORD],
  },
  {
    name: 'forced change',
    element: () => <ChangePasswordPage />,
    api: 'changePassword',
    submit: 'cp-submit',
    fill: () => {
      type('cp-current-password', TEMPORARY);
      type('cp-new-password', PASSWORD);
      type('cp-confirm-password', PASSWORD);
    },
    sent: [TEMPORARY, PASSWORD, 'check-token'],
    secrets: [TEMPORARY, PASSWORD],
  },
  {
    name: 'reset',
    element: () => <ResetPasswordPage token={LINK_TOKEN} onDone={() => {}} onRequestNewLink={() => {}} />,
    api: 'resetPassword',
    submit: 'reset-submit',
    fill: () => { type('reset-new-password', PASSWORD); type('reset-confirm-password', PASSWORD); },
    sent: [LINK_TOKEN, PASSWORD],
    secrets: [LINK_TOKEN, PASSWORD],
  },
  {
    name: 'set password',
    element: () => <SetPassword />,
    api: 'setPasswordForNewUser',
    submit: 'sp-submit',
    fill: () => { type('sp-password', PASSWORD); type('sp-confirm', PASSWORD); },
    sent: [LINK_TOKEN, PASSWORD],
    secrets: [LINK_TOKEN, PASSWORD],
  },
];

let spoken;

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
  spoken = ['log', 'info', 'warn', 'error', 'debug', 'trace']
    .map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
  window.turnstile = {
    render: (_container, opts) => { opts.callback('check-token'); return 'widget'; },
    remove: () => {},
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  delete window.turnstile;
});

/** Everywhere a secret could be read back from, as one string. Field values are not among them. */
function readable() {
  const attributes = [...document.querySelectorAll('*')]
    .flatMap((node) => [...node.attributes])
    .filter((a) => a.name !== 'value')
    .map((a) => a.value);
  return JSON.stringify([
    { ...localStorage },
    { ...sessionStorage },
    spoken.flatMap((spy) => spy.mock.calls).map((call) => call.map((arg) => `${arg} ${JSON.stringify(arg)}`)),
    window.location.href,
    window.history.state,
    document.body.textContent,
    attributes,
  ]);
}

async function send(form) {
  render(<AuthProvider>{form.element()}</AuthProvider>);
  form.fill();
  await act(async () => { fireEvent.click(screen.getByTestId(form.submit)); });
}

describe.each(FORMS)('the $name form', (form) => {
  it.each([
    ['succeeds', () => Promise.resolve(SESSION)],
    ['fails', () => Promise.reject(new Error('Network Error'))],
  ])('sends the password as typed, and keeps no secret readable when the request %s', async (_how, answer) => {
    AuthApi[form.api].mockImplementation(answer);

    await send(form);

    expect(AuthApi[form.api].mock.calls).toEqual([form.sent]);
    const text = readable();
    form.secrets.forEach((secret) => expect(text).not.toContain(secret.trim()));
  });
});

describe('asking for a new link from a dead one', () => {
  it('replaces the dead link in the history rather than adding to it', async () => {
    window.history.replaceState({}, '', `/reset#token=${LINK_TOKEN}`);
    AuthApi.resetPassword.mockRejectedValue({ response: { data: { error: 'This reset link has expired' } } });
    await send(FORMS[2]);
    const entries = window.history.length;
    const pushed = vi.spyOn(window.history, 'pushState');
    const replaced = vi.spyOn(window.history, 'replaceState');

    fireEvent.click(screen.getByTestId('reset-new-link'));

    expect(replaced.mock.calls).toEqual([[{}, '', '/']]);
    expect(pushed).not.toHaveBeenCalled();
    expect(window.history.length).toBe(entries);
  });
});
