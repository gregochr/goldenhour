import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import turnstileSlotFixture from './turnstileSlotFixture.js';
import RegisterForm from '../components/register/RegisterForm.jsx';

const form = (over = {}, turnstile = {}) => ({
  username: 'alice',
  setUsername: vi.fn(),
  usernameValid: true,
  emailValid: true,
  marketingOptIn: false,
  setMarketingOptIn: vi.fn(),
  termsAccepted: true,
  setTermsAccepted: vi.fn(),
  held: false,
  submit: vi.fn((event) => event.preventDefault()),
  turnstile: turnstileSlotFixture(turnstile),
  ...over,
});
const element = (values, props = {}) => (
  <RegisterForm
    form={values}
    email="a@b.co"
    setEmail={vi.fn()}
    error=""
    loading={false}
    onBackToLogin={vi.fn()}
    {...props}
  />
);
const button = () => screen.getByTestId('reg-submit');

describe('RegisterForm', () => {
  afterEach(() => { delete window.turnstile; });

  it('submits the form and offers the way back to sign in', () => {
    const values = form();
    const back = vi.fn();
    render(element(values, { onBackToLogin: back }));

    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    fireEvent.click(screen.getByTestId('reg-back-to-login'));

    expect(values.submit).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('passes the widget’s answers to the slot, and draws a new widget when the key moves', () => {
    const widgets = [];
    window.turnstile = { render: vi.fn((_el, opts) => widgets.push(opts)), remove: vi.fn() };
    const values = form();
    const { rerender } = render(element(values));

    act(() => widgets[0].callback('new'));
    act(() => widgets[0]['expired-callback']());
    rerender(element(form({}, { resetKey: 1 })));

    expect(values.turnstile.setToken.mock.calls).toEqual([['new'], ['']]);
    expect(widgets).toHaveLength(2);
  });

  it('tells the slot when the widget cannot be drawn', () => {
    window.turnstile = { render: vi.fn(() => { throw new Error('domain'); }), remove: vi.fn() };
    const values = form();
    render(element(values));

    expect(values.turnstile.setLoadFailed).toHaveBeenCalledWith(true);
  });

  it('says so, and cannot send, when the script could not load', () => {
    render(element(form({}, { loadFailed: true, token: '' })));

    expect(screen.getByTestId('turnstile-unavailable')).toHaveAttribute('role', 'status');
    expect(screen.queryByTestId('turnstile-widget')).toBeNull();
    expect(button()).toBeDisabled();
  });

  it('asks for the terms, and says why the button is off', () => {
    render(element(form({ termsAccepted: false })));

    expect(button()).toBeDisabled();
    expect(button()).toHaveAccessibleDescription('Agree to the terms to continue');
  });

  it('holds the button, enabled, while the request is out', () => {
    render(element(form({ held: true }), { loading: true }));

    expect(button()).toHaveTextContent('Creating account…');
    expect(button()).toHaveAttribute('aria-disabled', 'true');
    expect(button()).toBeEnabled();
  });

  it('once ready it is neither held nor described', () => {
    render(element(form()));

    expect(button()).toBeEnabled();
    expect(button()).not.toHaveAttribute('aria-disabled');
    expect(button()).not.toHaveAttribute('aria-describedby');
  });

  it('shows the page’s refusal', () => {
    render(element(form(), { error: 'That username is taken' }));

    expect(screen.getByRole('alert')).toHaveTextContent('That username is taken');
  });
});
