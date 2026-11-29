import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  cancelAskTypeahead, startAskTypeahead, takeAskTypeahead, TYPEAHEAD_TIMEOUT_MS,
} from '../utils/askTypeahead.js';

/** Fires a keydown at {@code target} and returns the event. */
function press(key, init = {}, target = document.body) {
  const event = new KeyboardEvent('keydown', {
    key, bubbles: true, cancelable: true, ...init,
  });
  target.dispatchEvent(event);
  return event;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  cancelAskTypeahead();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('askTypeahead', () => {
  it('buffers printable keys and prevents them reaching anyone else', () => {
    const bubbled = vi.fn();
    document.addEventListener('keydown', bubbled);
    startAskTypeahead();
    const a = press('h');
    const b = press(' ');
    document.removeEventListener('keydown', bubbled);
    expect(a.defaultPrevented).toBe(true);
    expect(b.defaultPrevented).toBe(true);
    expect(bubbled).not.toHaveBeenCalled();
    expect(takeAskTypeahead()).toBe('h ');
  });

  it('leaves modifier combos, composition and non-printing keys alone', () => {
    startAskTypeahead();
    expect(press('a', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press('a', { metaKey: true }).defaultPrevented).toBe(false);
    expect(press('a', { altKey: true }).defaultPrevented).toBe(false);
    expect(press('a', { isComposing: true }).defaultPrevented).toBe(false);
    expect(press('Tab').defaultPrevented).toBe(false);
    expect(press('Enter').defaultPrevented).toBe(false);
    expect(takeAskTypeahead()).toBe('');
  });

  it('Backspace trims the last buffered character, and is prevented', () => {
    startAskTypeahead();
    press('a');
    press('b');
    expect(press('Backspace').defaultPrevented).toBe(true);
    expect(press('Backspace').defaultPrevented).toBe(true);
    expect(press('Backspace').defaultPrevented).toBe(true);
    press('c');
    expect(takeAskTypeahead()).toBe('c');
  });

  it('Escape cancels the buffer and is not swallowed', () => {
    startAskTypeahead();
    press('a');
    expect(press('Escape').defaultPrevented).toBe(false);
    expect(takeAskTypeahead()).toBe('');
    expect(press('b').defaultPrevented).toBe(false);
  });

  it.each(['input', 'textarea', 'select'])('ignores keys aimed at a %s', (tag) => {
    const el = document.body.appendChild(document.createElement(tag));
    startAskTypeahead();
    expect(press('a', {}, el).defaultPrevented).toBe(false);
    expect(takeAskTypeahead()).toBe('');
  });

  it('ignores keys aimed at a contenteditable element', () => {
    const el = document.body.appendChild(document.createElement('div'));
    Object.defineProperty(el, 'isContentEditable', { value: true });
    startAskTypeahead();
    expect(press('a', {}, el).defaultPrevented).toBe(false);
  });

  it('gives up after the timeout, so a surface that never focuses cannot swallow keys', () => {
    startAskTypeahead();
    press('a');
    vi.advanceTimersByTime(TYPEAHEAD_TIMEOUT_MS);
    expect(press('b').defaultPrevented).toBe(false);
    expect(takeAskTypeahead()).toBe('');
  });

  it('starting twice keeps the buffer and the original timeout', () => {
    startAskTypeahead();
    press('a');
    vi.advanceTimersByTime(TYPEAHEAD_TIMEOUT_MS - 100);
    startAskTypeahead();
    press('b');
    vi.advanceTimersByTime(100);
    expect(press('c').defaultPrevented).toBe(false);
    expect(takeAskTypeahead()).toBe('');
  });

  it('starting twice does not reset what was typed', () => {
    startAskTypeahead();
    press('a');
    startAskTypeahead();
    press('b');
    expect(takeAskTypeahead()).toBe('ab');
  });

  it('take returns the text and stops; later keys pass, and a second take is empty', () => {
    startAskTypeahead();
    press('a');
    expect(takeAskTypeahead()).toBe('a');
    expect(press('b').defaultPrevented).toBe(false);
    expect(takeAskTypeahead()).toBe('');
  });

  it('take and cancel with nothing started do nothing', () => {
    expect(takeAskTypeahead()).toBe('');
    expect(() => cancelAskTypeahead()).not.toThrow();
  });
});
