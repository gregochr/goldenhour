import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import useShellAskRestore from '../hooks/useShellAskRestore.js';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const button = ({ disabled = false, attached = true } = {}) => {
  const node = document.createElement('button');
  node.disabled = disabled;
  node.focus = vi.fn();
  if (attached) document.body.appendChild(node);
  return node;
};

const inputs = (over = {}) => ({
  askTriggerRef: { current: button() },
  screenFocusNode: vi.fn(() => 'screen'),
  setAskUpsellFor: vi.fn(),
  askUpsellOpen: false,
  askEntryKind: 'bar',
  shellRef: { current: document.createElement('div') },
  ...over,
});

const mount = (given = inputs()) => ({ ...renderHook((props) => useShellAskRestore(props), { initialProps: given }), given });

const foreignDialog = () => {
  const node = document.createElement('div');
  node.setAttribute('role', 'dialog');
  document.body.appendChild(node);
};

const escape = (key = 'Escape') => ({ key, stopPropagation: vi.fn(), preventDefault: vi.fn() });

describe('useShellAskRestore — where focus goes back', () => {
  it('is the Ask entry while it can take focus', () => {
    const { result, given } = mount();

    expect(result.current.askRestoreFallback()).toBe(given.askTriggerRef.current);
  });

  it.each([
    ['disabled', { disabled: true }],
    ['off the page', { attached: false }],
  ])('is the screen when the entry is %s', (_name, shape) => {
    const { result } = mount(inputs({ askTriggerRef: { current: button(shape) } }));

    expect(result.current.askRestoreFallback()).toBe('screen');
  });

  it('keeps the same function across renders', () => {
    const { result, rerender, given } = mount();
    const first = result.current.askRestoreFallback;

    rerender({ ...given, askUpsellOpen: true });

    expect(result.current.askRestoreFallback).toBe(first);
  });
});

describe('useShellAskRestore — the upsell', () => {
  it('closes with focus returned only when asked to', () => {
    const { result, given } = mount();
    const trigger = given.askTriggerRef.current;

    result.current.closeAskUpsell({ restoreFocus: false });
    expect(trigger.focus).not.toHaveBeenCalled();
    result.current.closeAskUpsell({ restoreFocus: true });

    expect(trigger.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(given.setAskUpsellFor).toHaveBeenCalledTimes(2);
  });

  it('toggles: opens for the entry there is, closes when open even over a foreign dialog', () => {
    const closed = mount();
    closed.result.current.toggleAskUpsell();
    expect(closed.given.setAskUpsellFor).toHaveBeenCalledWith('bar');

    const open = mount(inputs({ askUpsellOpen: true }));
    foreignDialog();
    open.result.current.toggleAskUpsell();
    expect(open.given.setAskUpsellFor).toHaveBeenCalledWith(null);
  });

  it('does not open over a dialog the shell does not own, and says one is there', () => {
    const { result, given } = mount();
    expect(result.current.isForeignDialogOpen()).toBe(false);
    foreignDialog();

    result.current.toggleAskUpsell();

    expect(given.setAskUpsellFor).not.toHaveBeenCalled();
    expect(result.current.isForeignDialogOpen()).toBe(true);
  });

  it('takes Escape on the trigger for itself, without moving focus', () => {
    const { result, given } = mount();
    const event = escape();

    result.current.onAskTriggerKeyDown(event);

    expect(event.stopPropagation).toHaveBeenCalled();
    expect(event.preventDefault).toHaveBeenCalled();
    expect(given.setAskUpsellFor).toHaveBeenCalledWith(null);
    expect(given.askTriggerRef.current.focus).not.toHaveBeenCalled();
  });

  it.each([
    ['another key', 'Enter', false],
    ['Escape under a foreign dialog', 'Escape', true],
  ])('leaves %s alone', (_name, key, foreign) => {
    const { result, given } = mount();
    if (foreign) foreignDialog();
    const event = escape(key);

    result.current.onAskTriggerKeyDown(event);

    expect(event.stopPropagation).not.toHaveBeenCalled();
    expect(given.setAskUpsellFor).not.toHaveBeenCalled();
  });
});
