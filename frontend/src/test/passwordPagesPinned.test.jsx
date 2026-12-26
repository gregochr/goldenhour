/**
 * What the four password pages do that their own suites do not pin: the human check is replaced after a
 * failed attempt and its token is never sent twice, the password rules at their boundary, what is held
 * while a request is out, and the order of the steps after a reset.
 */
import { render, screen, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import LoginPage from '../components/LoginPage.jsx';
import ChangePasswordPage from '../components/ChangePasswordPage.jsx';
import ForgotPasswordPage from '../components/auth/ForgotPasswordPage.jsx';
import ResetPasswordPage from '../components/auth/ResetPasswordPage.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';
import * as AuthApi from '../api/authApi.js';

vi.mock('../api/authApi.js');

const GOOD = 'Abcdef1!';
const SEVEN = 'Abcde1!';
const RULES = [
  'At least 8 characters', 'One uppercase letter', 'One lowercase letter', 'One number',
  'One special character', 'Passwords match',
];

/** Each widget drawn solves itself with its own token, `token-1`, `token-2`, …; `widgets` keeps them. */
let widgets;
function installTurnstile({ solve = true } = {}) {
  widgets = [];
  window.turnstile = {
    render: vi.fn((_container, opts) => {
      widgets.push(opts);
      if (solve) opts.callback(`token-${widgets.length}`);
      return `widget-${widgets.length}`;
    }),
    remove: vi.fn(),
  };
}

/** A promise the test settles itself. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const page = (element) => render(<AuthProvider>{element}</AuthProvider>);
const type = (testId, value) => fireEvent.change(screen.getByTestId(testId), { target: { value } });
const submit = async (testId) => {
  await act(async () => { fireEvent.click(screen.getByTestId(testId)); });
};
const submitForm = async (testId) => {
  await act(async () => { fireEvent.submit(screen.getByTestId(testId).closest('form')); });
};
const refusal = (error) => ({ response: { data: { error } } });
const unmet = () => [...document.querySelectorAll('li[data-ok="false"]')].map((li) => li.textContent.slice(1));

const PAGES = {
  login: {
    element: () => <LoginPage />,
    api: 'login',
    submit: 'login-submit',
    error: 'login-error',
    idle: 'Sign in',
    busy: 'Signing in…',
    fill: () => { type('login-username', 'jane'); type('login-password', 'pw'); },
    fields: ['login-username', 'login-password'],
    sent: (token) => ['jane', 'pw', token],
  },
  change: {
    element: () => <ChangePasswordPage />,
    api: 'changePassword',
    submit: 'cp-submit',
    error: 'cp-error',
    idle: 'Set new password',
    busy: 'Saving…',
    fill: () => {
      type('cp-current-password', 'Temp-Pass1!');
      type('cp-new-password', GOOD);
      type('cp-confirm-password', GOOD);
    },
    fields: ['cp-current-password', 'cp-new-password', 'cp-confirm-password'],
    sent: (token) => ['Temp-Pass1!', GOOD, token],
  },
  forgot: {
    element: () => <ForgotPasswordPage onBackToLogin={vi.fn()} />,
    api: 'requestPasswordReset',
    submit: 'forgot-submit',
    error: 'forgot-error',
    idle: 'Send reset link',
    busy: 'Sending…',
    fill: () => type('forgot-email', 'jane@example.com'),
    fields: ['forgot-email'],
    sent: (token) => ['jane@example.com', token],
  },
};

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  installTurnstile();
});

afterEach(() => {
  delete window.turnstile;
  localStorage.clear();
  window.history.replaceState({}, '', '/');
});

describe.each(Object.entries(PAGES))('the human check on the %s page', (_name, spec) => {
  it('is replaced after a failed attempt, and the next request carries the new token, not the spent one', async () => {
    AuthApi[spec.api].mockRejectedValue(refusal('No'));
    page(spec.element());
    spec.fill();
    await submit(spec.submit);

    expect(widgets).toHaveLength(2);
    expect(window.turnstile.remove).toHaveBeenCalledWith('widget-1');

    spec.fill();
    await submit(spec.submit);

    expect(AuthApi[spec.api].mock.calls).toEqual([spec.sent('token-1'), spec.sent('token-2')]);
    expect(widgets).toHaveLength(3);
  });

  it('holds submit after a failure until the new widget solves', async () => {
    AuthApi[spec.api].mockRejectedValue(refusal('No'));
    installTurnstile({ solve: false });
    page(spec.element());
    spec.fill();
    act(() => widgets[0].callback('first'));
    await submit(spec.submit);

    spec.fill();
    expect(widgets).toHaveLength(2);
    expect(screen.getByTestId(spec.submit)).toBeDisabled();
  });

  it('holds submit again when the widget reports an error or expiry', () => {
    page(spec.element());
    spec.fill();
    expect(screen.getByTestId(spec.submit)).toBeEnabled();

    act(() => widgets[0]['error-callback']());

    expect(screen.getByTestId(spec.submit)).toBeDisabled();
  });

  it('holds the fields and says it is busy while the request is out', async () => {
    const answer = deferred();
    AuthApi[spec.api].mockReturnValue(answer.promise);
    page(spec.element());
    spec.fill();
    await submit(spec.submit);

    expect(screen.getByTestId(spec.submit)).toHaveTextContent(spec.busy);
    expect(screen.getByTestId(spec.submit)).toBeDisabled();
    spec.fields.forEach((id) => expect(screen.getByTestId(id)).toBeDisabled());

    await act(async () => { answer.reject(refusal('No')); });

    expect(screen.getByTestId(spec.submit)).toHaveTextContent(spec.idle);
    spec.fields.forEach((id) => expect(screen.getByTestId(id)).toBeEnabled());
  });

  it('keeps the same field nodes across a failure, with a revealed password still revealed', async () => {
    AuthApi[spec.api].mockRejectedValue(refusal('No'));
    page(spec.element());
    screen.queryAllByRole('button', { name: /^Show / }).forEach((eye) => fireEvent.click(eye));
    spec.fill();
    const before = spec.fields.map((id) => screen.getByTestId(id));
    const types = before.map((node) => node.type);

    await submit(spec.submit);

    spec.fields.forEach((id, i) => {
      expect(screen.getByTestId(id)).toBe(before[i]);
      expect(screen.getByTestId(id).type).toBe(types[i]);
    });
  });
});

describe('the sign-in page', () => {
  it('draws the no-check line without a live role, unlike the other pages', () => {
    window.turnstile.render = vi.fn(() => { throw new Error('no'); });
    page(<LoginPage />);

    expect(screen.getByTestId('turnstile-unavailable')).not.toHaveAttribute('role');
  });

  it('keeps the token in a hidden field of the form', () => {
    page(<LoginPage />);

    const hidden = screen.getByTestId('login-submit').closest('form').querySelector('input[type="hidden"]');
    expect(hidden).toHaveAttribute('name', 'turnstile-token');
    expect(hidden).toHaveValue('token-1');
  });

  it('draws no register link without a handler', () => {
    page(<LoginPage />);

    expect(screen.queryByTestId('login-register-link')).not.toBeInTheDocument();
  });
});

describe('the forgot page', () => {
  it('announces the no-check line', () => {
    window.turnstile.render = vi.fn(() => { throw new Error('no'); });
    page(<ForgotPasswordPage onBackToLogin={vi.fn()} />);

    expect(screen.getByTestId('turnstile-unavailable')).toHaveAttribute('role', 'status');
  });

  it('clears the old sentence while the next request is out, and sends once for two submits', async () => {
    AuthApi.requestPasswordReset.mockRejectedValueOnce(refusal('No'));
    const answer = deferred();
    AuthApi.requestPasswordReset.mockReturnValueOnce(answer.promise);
    page(<ForgotPasswordPage onBackToLogin={vi.fn()} />);
    type('forgot-email', 'jane@example.com');
    await submit('forgot-submit');
    expect(screen.getByTestId('forgot-error')).toBeInTheDocument();

    await submitForm('forgot-submit');
    await submitForm('forgot-submit');

    expect(screen.queryByTestId('forgot-error')).not.toBeInTheDocument();
    expect(AuthApi.requestPasswordReset).toHaveBeenCalledTimes(2);
    await act(async () => { answer.resolve({}); });
  });

  it('sends nothing for a submit without a token', async () => {
    installTurnstile({ solve: false });
    page(<ForgotPasswordPage onBackToLogin={vi.fn()} />);
    type('forgot-email', 'jane@example.com');

    await submitForm('forgot-submit');

    expect(AuthApi.requestPasswordReset).not.toHaveBeenCalled();
  });
});

describe('the forced password change', () => {
  it('sends nothing for a submit while a rule is unmet', async () => {
    page(<ChangePasswordPage />);
    type('cp-new-password', GOOD);
    type('cp-confirm-password', GOOD);

    await submitForm('cp-submit');

    expect(AuthApi.changePassword).not.toHaveBeenCalled();
  });

  it('signs out from its own button, without sending a change', () => {
    localStorage.setItem('goldenhour_refresh', 'r');
    AuthApi.logout.mockResolvedValue({});
    page(<ChangePasswordPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(AuthApi.logout).toHaveBeenCalledTimes(1);
    expect(AuthApi.changePassword).not.toHaveBeenCalled();
  });
});

describe.each([
  ['change', () => <ChangePasswordPage />, 'cp'],
  ['reset', () => <ResetPasswordPage token="t" onDone={vi.fn()} onRequestNewLink={vi.fn()} />, 'reset'],
])('the password rules on the %s page', (_name, element, prefix) => {
  it('are the same six, in the same words and order', () => {
    page(element());

    expect(unmet()).toEqual(RULES);
  });

  it('wants eight characters, not seven', () => {
    page(element());

    type(`${prefix}-new-password`, SEVEN);
    type(`${prefix}-confirm-password`, SEVEN);

    expect(unmet()).toEqual(['At least 8 characters']);
  });
});

describe('the reset page', () => {
  const fill = () => { type('reset-new-password', GOOD); type('reset-confirm-password', GOOD); };

  it('sends nothing for a submit while the passwords differ', async () => {
    page(<ResetPasswordPage token="t" onDone={vi.fn()} onRequestNewLink={vi.fn()} />);
    type('reset-new-password', GOOD);

    await submitForm('reset-submit');

    expect(AuthApi.resetPassword).not.toHaveBeenCalled();
  });

  it('clears the old sentence on a new attempt and sends once for two submits', async () => {
    AuthApi.resetPassword.mockRejectedValueOnce(refusal('Too common'));
    const answer = deferred();
    AuthApi.resetPassword.mockReturnValueOnce(answer.promise);
    page(<ResetPasswordPage token="t" onDone={vi.fn()} onRequestNewLink={vi.fn()} />);
    fill();
    await submit('reset-submit');

    await submitForm('reset-submit');
    await submitForm('reset-submit');

    expect(screen.queryByTestId('reset-error')).not.toBeInTheDocument();
    expect(AuthApi.resetPassword).toHaveBeenCalledTimes(2);
    await act(async () => { answer.reject(refusal('No')); });
  });

  it('stores the session, then clears the URL, then hands over, still saying it is busy', async () => {
    window.history.replaceState({}, '', '/reset#token=t');
    AuthApi.resetPassword.mockResolvedValue({ accessToken: 'a', refreshToken: 'r', role: 'LITE_USER' });
    const seen = [];
    const replace = window.history.replaceState.bind(window.history);
    const spy = vi.spyOn(window.history, 'replaceState').mockImplementation((...args) => {
      seen.push(['url', args[2], localStorage.getItem('goldenhour_token')]);
      replace(...args);
    });
    const onDone = vi.fn(() => seen.push(['done', window.location.pathname]));
    page(<ResetPasswordPage token="t" onDone={onDone} onRequestNewLink={vi.fn()} />);
    fill();

    await submit('reset-submit');
    spy.mockRestore();

    expect(seen).toEqual([['url', '/', 'a'], ['done', '/']]);
    expect(screen.getByTestId('reset-submit')).toHaveTextContent('Saving…');
    expect(screen.getByTestId('reset-submit')).toBeDisabled();
  });

  it('clears the URL before asking for a new link', async () => {
    window.history.replaceState({}, '', '/reset#token=t');
    AuthApi.resetPassword.mockRejectedValue(refusal('This reset link has expired'));
    const at = [];
    const onRequestNewLink = vi.fn(() => at.push(window.location.pathname + window.location.hash));
    page(<ResetPasswordPage token="t" onDone={vi.fn()} onRequestNewLink={onRequestNewLink} />);
    fill();
    await submit('reset-submit');

    fireEvent.click(screen.getByTestId('reset-new-link'));

    expect(at).toEqual(['/']);
  });
});
