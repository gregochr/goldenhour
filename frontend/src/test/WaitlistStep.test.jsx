import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import WaitlistStep from '../components/register/WaitlistStep.jsx';

/** A Turnstile that keeps each widget's options and answers none of them on its own. */
function installTurnstile() {
  const widgets = [];
  window.turnstile = { render: vi.fn((_el, opts) => widgets.push(opts)), remove: vi.fn() };
  return widgets;
}

const waitlist = (over = {}, turnstile = {}) => ({
  email: 'a@b.co',
  setEmail: vi.fn(),
  submitted: false,
  held: false,
  submit: vi.fn((event) => event.preventDefault()),
  turnstile: {
    token: 'tok', setToken: vi.fn(), resetKey: 0, loadFailed: false, setLoadFailed: vi.fn(), ...turnstile,
  },
  ...over,
});
const draw = (list, props = {}) => render(
  <WaitlistStep waitlist={list} error="" loading={false} onBackToLogin={vi.fn()} {...props} />,
);

describe('WaitlistStep', () => {
  afterEach(() => { delete window.turnstile; });

  it('draws the address in a labelled field and submits the form', () => {
    installTurnstile();
    const list = waitlist();
    draw(list);

    expect(screen.getByLabelText('Email')).toHaveValue('a@b.co');
    expect(screen.getByTestId('waitlist-submit')).not.toHaveAttribute('aria-disabled');
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'c@d.co' } });
    fireEvent.click(screen.getByRole('button', { name: 'Notify me' }));

    expect(list.setEmail).toHaveBeenCalledWith('c@d.co');
    expect(list.submit).toHaveBeenCalledTimes(1);
  });

  it('asks the browser for an address before it submits', () => {
    installTurnstile();
    draw(waitlist());

    expect(screen.getByLabelText('Email')).toBeRequired();
    expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email');
  });

  it('passes the widget’s answers to the slot', () => {
    const widgets = installTurnstile();
    const list = waitlist();
    draw(list);

    act(() => widgets[0].callback('new'));
    act(() => widgets[0]['expired-callback']());

    expect(list.turnstile.setToken.mock.calls).toEqual([['new'], ['']]);
  });

  it('tells the slot when the widget cannot be drawn', () => {
    window.turnstile = { render: vi.fn(() => { throw new Error('domain'); }), remove: vi.fn() };
    const list = waitlist();
    draw(list);

    expect(list.turnstile.setLoadFailed).toHaveBeenCalledWith(true);
  });

  it('draws a new widget when the reset key moves', () => {
    const widgets = installTurnstile();
    const { rerender } = draw(waitlist());

    rerender(<WaitlistStep waitlist={waitlist({}, { resetKey: 1 })} error="" loading={false} onBackToLogin={vi.fn()} />);

    expect(widgets).toHaveLength(2);
  });

  it('says so, and draws no widget, when the script could not load', () => {
    const widgets = installTurnstile();
    draw(waitlist({}, { loadFailed: true, token: '' }));

    expect(screen.getByRole('status')).toHaveTextContent("Security check couldn't load");
    expect(widgets).toHaveLength(0);
    expect(screen.getByTestId('waitlist-submit')).toBeDisabled();
  });

  it('holds the field and the button while the request is out', () => {
    installTurnstile();
    draw(waitlist({ held: true }), { loading: true });

    const button = screen.getByRole('button', { name: 'Submitting…' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toBeEnabled();
    expect(screen.getByLabelText('Email')).toHaveAttribute('readonly');
  });

  it('shows the page’s refusal', () => {
    installTurnstile();
    draw(waitlist(), { error: 'Not just now.' });

    expect(screen.getByRole('alert')).toHaveTextContent('Not just now.');
  });

  it('once sent, confirms in place of the form and keeps the way back', () => {
    const back = vi.fn();
    draw(waitlist({ submitted: true }), { onBackToLogin: back });

    expect(screen.getByTestId('waitlist-success')).toBeInTheDocument();
    expect(screen.queryByTestId('waitlist-email')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(back).toHaveBeenCalledTimes(1);
  });
});
