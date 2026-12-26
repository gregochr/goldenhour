/**
 * What a reader sees when signing in goes wrong, over the real provider, authApi and axios client with a
 * fake transport: which sentence is shown, that nothing is stored for an answer without a session, and
 * that the form keeps the username and puts focus on the password.
 */
import React from 'react';
import { render, screen, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import apiClient from '../api/axiosClient.js';
import LoginPage from '../components/LoginPage.jsx';
import ResetPasswordPage from '../components/auth/ResetPasswordPage.jsx';
import { AuthProvider, useAuth } from '../context/AuthContext.jsx';

vi.mock('../api/forecastApi.js', () => ({ clearForecastDetailCache: vi.fn() }));

const UNREACHABLE = 'We couldn\'t reach PhotoCast. Please try again.';
const INVALID = 'Invalid username or password.';
const HTML = '<!doctype html><html><body>Bad gateway</body></html>';

let realAdapter;
let answer;
let sent;

function transport(config) {
  sent.push({ url: config.url, body: config.data });
  const [status, data] = answer;
  const response = { status, data, config, headers: {} };
  if (status === 0) return Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', config));
  if (status >= 400) return Promise.reject(new AxiosError('refused', 'ERR', config, null, response));
  return Promise.resolve(response);
}

beforeEach(() => {
  localStorage.clear();
  sent = [];
  realAdapter = apiClient.defaults.adapter;
  apiClient.defaults.adapter = transport;
  window.turnstile = {
    render: vi.fn((_container, opts) => {
      opts.callback('human');
      return 'widget';
    }),
    remove: vi.fn(),
    reset: vi.fn(),
  };
});

afterEach(() => {
  apiClient.defaults.adapter = realAdapter;
  delete window.turnstile;
  localStorage.clear();
});

async function signIn(user, name = 'jane') {
  await user.type(screen.getByLabelText('Username or email'), name);
  await user.type(screen.getByTestId('login-password'), 'Secret-1');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

function renderLogin() {
  render(<AuthProvider><LoginPage /></AuthProvider>);
  return userEvent.setup();
}

describe('a failed sign-in: the sentence', () => {
  it.each([
    ['a network error', 0, undefined, UNREACHABLE],
    ['a 502 HTML page', 502, HTML, UNREACHABLE],
    ['a 504 HTML page', 504, HTML, UNREACHABLE],
    ['an empty 503', 503, '', UNREACHABLE],
    ['a 401 with no body', 401, '', INVALID],
    ['a 400 with no body', 400, '', UNREACHABLE],
    ['a 403 with no body', 403, '', UNREACHABLE],
    ['a 500 naming its status', 500, { error: 'Internal Server Error' }, UNREACHABLE],
    ['a 503 with a sentence of its own', 503, { error: 'Service Unavailable' }, UNREACHABLE],
    ['the server\'s own sentence on a 429', 429, { error: 'Too many attempts.' }, 'Too many attempts.'],
    ['the server\'s own sentence on a 401', 401, { error: 'Account disabled.' }, 'Account disabled.'],
  ])('for %s', async (_, status, data, words) => {
    answer = [status, data];
    const user = renderLogin();

    await signIn(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(words);
  });

  it.each([['an empty body', ''], ['an HTML page', HTML], ['no token', { role: 'PRO_USER' }]])(
    'treats a 200 with %s as a failure and stores nothing', async (_, data) => {
      answer = [200, data];
      const user = renderLogin();

      await signIn(user);

      expect(await screen.findByRole('alert')).toHaveTextContent(UNREACHABLE);
      expect(Object.keys(localStorage)).toEqual([]);
    },
  );
});

describe('a failed sign-in: the form', () => {
  it('does not take focus to the password when the page loads', () => {
    renderLogin();

    expect(screen.getByTestId('login-password')).not.toHaveFocus();
  });

  it('keeps the username, empties the password and focuses the password', async () => {
    answer = [401, ''];
    const user = renderLogin();

    await signIn(user);
    await screen.findByRole('alert');

    expect(screen.getByLabelText('Username or email')).toHaveValue('jane');
    expect(screen.getByTestId('login-password')).toHaveValue('');
    await waitFor(() => expect(screen.getByTestId('login-password')).toHaveFocus());
  });

  it('keeps an edited username and announces the same sentence again', async () => {
    answer = [401, ''];
    const user = renderLogin();
    await signIn(user);
    const first = await screen.findByRole('alert');

    await user.type(screen.getByLabelText('Username or email'), '2');
    await user.type(screen.getByTestId('login-password'), 'Secret-2');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(screen.getByRole('alert')).not.toBe(first));
    expect(screen.getByLabelText('Username or email')).toHaveValue('jane2');
    await waitFor(() => expect(screen.getByTestId('login-password')).toHaveFocus());
    expect(sent).toHaveLength(2);
  });
});

describe('the other calls that store a session', () => {
  it.each([['an empty body', ''], ['an HTML page', HTML]])(
    'a password reset answered 200 with %s shows the sentence and stores nothing', async (_, data) => {
      answer = [200, data];
      const onDone = vi.fn();
      render(
        <AuthProvider>
          <ResetPasswordPage token="t" onDone={onDone} onRequestNewLink={vi.fn()} />
        </AuthProvider>,
      );
      const user = userEvent.setup();
      await user.type(screen.getByTestId('reset-new-password'), 'Secret-12!');
      await user.type(screen.getByTestId('reset-confirm-password'), 'Secret-12!');

      await user.click(screen.getByTestId('reset-submit'));

      expect(await screen.findByRole('alert')).toHaveTextContent(UNREACHABLE);
      expect(Object.keys(localStorage)).toEqual([]);
      expect(onDone).not.toHaveBeenCalled();
    },
  );

  function Actions({ out }) {
    const auth = useAuth();
    out.current = auth;
    return <span data-testid="must-change">{String(auth.mustChangePassword)}</span>;
  }

  it('set-password and invite sign-up refuse an answer with no token', async () => {
    const out = {};
    render(<AuthProvider><Actions out={out} /></AuthProvider>);

    expect(() => out.current.completeRegistration('')).toThrow(UNREACHABLE);
    expect(Object.keys(localStorage)).toEqual([]);
  });

  it.each([['an empty body', ''], ['an HTML page', HTML]])(
    'a password change answered 200 with %s fails and leaves the first-login gate up', async (_, data) => {
      localStorage.setItem('goldenhour_token', 'access');
      localStorage.setItem('goldenhour_must_change', 'true');
      answer = [200, data];
      const out = {};
      render(<AuthProvider><Actions out={out} /></AuthProvider>);

      await act(async () => {
        await expect(out.current.changePassword('a', 'b', 't')).rejects.toThrow(UNREACHABLE);
      });

      expect(screen.getByTestId('must-change')).toHaveTextContent('true');
      expect(localStorage.getItem('goldenhour_must_change')).toBe('true');
    },
  );
});
