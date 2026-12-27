import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';

// Loaded afresh in each test so the module's own starting state (nothing buffering) is read during a test, not left
// over from an earlier test's cleanup.
let startAskTypeahead;
let takeAskTypeahead;
let cancelAskTypeahead;

function press(key) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  return event;
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  ({ startAskTypeahead, takeAskTypeahead, cancelAskTypeahead } = await import('../utils/askTypeahead.js'));
});
afterEach(() => {
  cancelAskTypeahead();
  vi.useRealTimers();
});

describe('askTypeahead — from a module that has never buffered', () => {
  it('buffers from the very first start', () => {
    startAskTypeahead();
    expect(press('h').defaultPrevented).toBe(true);
    press('i');
    expect(takeAskTypeahead()).toBe('hi');
  });

  it('does not let a taken buffer\'s timeout cut a later buffer short', () => {
    startAskTypeahead();
    takeAskTypeahead();
    vi.advanceTimersByTime(1000);
    startAskTypeahead();
    vi.advanceTimersByTime(2500);
    press('x');
    expect(takeAskTypeahead()).toBe('x');
  });
});
