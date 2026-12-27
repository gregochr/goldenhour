import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import {
  ARRIVING_CLASS, CALLBACK_TIMEOUT_MS, CARD_CLASS, CLEANUP_TIMEOUT_MS, CLOSING_CLASS, FRAME_CLASS, canMorphClose, canMorphOpen,
  closeWithMotion, openWithMotion,
} from '../utils/mapMotion.js';

/**
 * The card-to-map morph's edges (`docs/engineering/screen-spec-plan.md` section 6): which cards are worth morphing from,
 * and the order in which a transition that is skipped, late or stale cleans up. `mapMotion.test.js` holds the main paths.
 */
let thumb;
let frame;

const box = (over = {}) => ({
  width: 100, height: 60, top: 10, left: 10, bottom: 70, right: 110, ...over,
});

const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

beforeEach(() => {
  document.body.innerHTML = `
    <div data-testid="wf-heat-card"><span class="wf-hc-cv" id="thumb"></span></div>
    <div data-map-screen="" id="frame"></div>`;
  thumb = document.getElementById('thumb');
  frame = document.getElementById('frame');
  thumb.getBoundingClientRect = () => box();
  document.startViewTransition = vi.fn(() => ({ finished: new Promise(() => {}) }));
});

afterEach(() => {
  delete document.startViewTransition;
  document.documentElement.className = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('canMorphClose — the card must be drawn and at least partly inside the viewport', () => {
  it('is true for a card fully on screen, and for one half off any edge', () => {
    expect(canMorphClose({ source: thumb, frame })).toBe(true);
    thumb.getBoundingClientRect = () => box({ top: -30, bottom: 30 });
    expect(canMorphClose({ source: thumb, frame })).toBe(true);
    thumb.getBoundingClientRect = () => box({ left: -50, right: 50 });
    expect(canMorphClose({ source: thumb, frame })).toBe(true);
    thumb.getBoundingClientRect = () => box({ top: window.innerHeight - 30, bottom: window.innerHeight + 30 });
    expect(canMorphClose({ source: thumb, frame })).toBe(true);
    thumb.getBoundingClientRect = () => box({ left: window.innerWidth - 50, right: window.innerWidth + 50 });
    expect(canMorphClose({ source: thumb, frame })).toBe(true);
  });

  it.each([
    ['has no width', { width: 0 }],
    ['has no height', { height: 0 }],
    ['ends exactly at the top edge', { top: -60, bottom: 0 }],
    ['lies wholly above the viewport', { top: -80, bottom: -20 }],
    ['ends exactly at the left edge', { left: -100, right: 0 }],
    ['lies wholly left of the viewport', { left: -150, right: -50 }],
    ['starts exactly at the bottom edge', { top: window.innerHeight, bottom: window.innerHeight + 60 }],
    ['lies wholly below the viewport', { top: window.innerHeight + 100, bottom: window.innerHeight + 160 }],
    ['starts exactly at the right edge', { left: window.innerWidth, right: window.innerWidth + 100 }],
    ['lies wholly right of the viewport', { left: window.innerWidth + 100, right: window.innerWidth + 200 }],
  ])('is false for a card that %s', (_name, over) => {
    thumb.getBoundingClientRect = () => box(over);
    expect(canMorphClose({ source: thumb, frame })).toBe(false);
  });
});

describe('openWithMotion — a transition that settles before the update has run', () => {
  it('waits for the update, then runs it once and cleans up', async () => {
    let callback;
    document.startViewTransition = vi.fn((cb) => {
      callback = cb;
      return { finished: Promise.reject(new Error('skipped')), updateCallbackDone: new Promise(() => {}) };
    });
    const update = vi.fn();
    const onDone = vi.fn();
    openWithMotion({ source: thumb, update, onDone });
    await settle();
    expect(update).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    expect(thumb.classList.contains(CARD_CLASS)).toBe(true);
    callback();
    expect(update).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(thumb.classList.contains(CARD_CLASS)).toBe(false);
    expect(frame.classList.contains(FRAME_CLASS)).toBe(false);
    expect(frame.classList.contains(ARRIVING_CLASS)).toBe(false);
  });
});

describe('openWithMotion — a transition that reports twice', () => {
  it('runs the done callback once when the update callback and the finish both reject', async () => {
    document.startViewTransition = vi.fn((callback) => ({
      finished: Promise.reject(new Error('skipped')),
      updateCallbackDone: Promise.resolve().then(callback).then(() => { throw new Error('aborted'); }),
    }));
    const onDone = vi.fn();
    openWithMotion({ source: thumb, update: vi.fn(), onDone });
    await settle();
    await settle();
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe('closeWithMotion — the order a close cleans up in', () => {
  let frameCallback;

  beforeEach(() => {
    frameCallback = null;
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback) => {
      frameCallback = callback;
      setTimeout(callback, 0);
      return 1;
    }));
  });

  it('names the frame and the page before the transition starts', async () => {
    let seen;
    document.startViewTransition = vi.fn((callback) => {
      seen = {
        frame: frame.classList.contains(FRAME_CLASS),
        root: document.documentElement.classList.contains(CLOSING_CLASS),
      };
      return { finished: new Promise(() => {}), updateCallbackDone: Promise.resolve().then(callback) };
    });
    const update = vi.fn();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    closeWithMotion({ source: thumb, frame, update });
    await vi.advanceTimersByTimeAsync(10);
    expect(seen).toEqual({ frame: true, root: true });
    await vi.advanceTimersByTimeAsync(CLEANUP_TIMEOUT_MS + 1);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('still closes when the transition was skipped before its callback arrived', async () => {
    let late;
    document.startViewTransition = vi.fn((callback) => {
      late = callback;
      return { finished: Promise.reject(new Error('skipped')), updateCallbackDone: new Promise(() => {}) };
    });
    const update = vi.fn();
    closeWithMotion({ source: thumb, frame, update });
    await settle();
    await settle();
    expect(late).toBeTypeOf('function');
    expect(update).not.toHaveBeenCalled();
    expect(document.documentElement.classList.contains(CLOSING_CLASS)).toBe(false);
    late();
    expect(update).toHaveBeenCalledTimes(1);
    expect(thumb.classList.contains(CARD_CLASS)).toBe(false);
  });

  it('cleans up when the update callback rejects, though the transition never reports finished', async () => {
    document.startViewTransition = vi.fn(() => ({
      finished: new Promise(() => {}), updateCallbackDone: Promise.reject(new Error('x')),
    }));
    closeWithMotion({ source: thumb, frame, update: vi.fn() });
    await settle();
    await settle();
    expect(document.documentElement.classList.contains(CLOSING_CLASS)).toBe(false);
    expect(frame.classList.contains(ARRIVING_CLASS)).toBe(false);
    expect(canMorphOpen({ source: thumb })).toBe(true);
  });

  it('never closes a view that was closed during the wait, even when the timeout comes round', async () => {
    const update = vi.fn();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    closeWithMotion({ source: thumb, frame, update });
    frame.hidden = true;
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(CLEANUP_TIMEOUT_MS + 50);
    expect(update).not.toHaveBeenCalled();
    expect(canMorphOpen({ source: thumb })).toBe(true);
  });

  it('starts no transition when the frame arrives after the timeout already closed plainly', async () => {
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback) => {
      frameCallback = callback;
      return 1;
    }));
    const update = vi.fn();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    closeWithMotion({ source: thumb, frame, update });
    await vi.advanceTimersByTimeAsync(CLEANUP_TIMEOUT_MS + 1);
    expect(update).toHaveBeenCalledTimes(1);
    frameCallback();
    expect(document.startViewTransition).not.toHaveBeenCalled();
    expect(frame.classList.contains(FRAME_CLASS)).toBe(false);
    expect(document.documentElement.classList.contains(CLOSING_CLASS)).toBe(false);
  });

  it('gives the card a full cleanup window from the moment its callback runs, not from the press', async () => {
    let callback;
    document.startViewTransition = vi.fn((cb) => {
      callback = cb;
      return { finished: new Promise(() => {}) };
    });
    const update = vi.fn();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    closeWithMotion({ source: thumb, frame, update });
    await vi.advanceTimersByTimeAsync(300);
    callback();
    expect(update).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(CLEANUP_TIMEOUT_MS - 200);
    // 700 ms after the press, 400 ms after the callback: the page is still named.
    expect(document.documentElement.classList.contains(CLOSING_CLASS)).toBe(true);
    await vi.advanceTimersByTimeAsync(CLEANUP_TIMEOUT_MS);
    expect(document.documentElement.classList.contains(CLOSING_CLASS)).toBe(false);
  });

  it('does not let a finished close clear the busy flag of the morph that followed it', async () => {
    let release;
    document.startViewTransition = vi.fn(() => ({
      finished: new Promise((resolve) => { release = resolve; }),
    }));
    const update = vi.fn();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    closeWithMotion({ source: thumb, frame, update });
    await vi.advanceTimersByTimeAsync(CLEANUP_TIMEOUT_MS + 1);
    expect(update).toHaveBeenCalledTimes(1);
    // A new open morph starts while the first close's transition has still not reported.
    document.startViewTransition = vi.fn(() => ({ finished: new Promise(() => {}) }));
    expect(openWithMotion({ source: thumb, update: vi.fn() })).toBe(true);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(canMorphOpen({ source: thumb })).toBe(false);
    await vi.advanceTimersByTimeAsync(CALLBACK_TIMEOUT_MS + 1);
    expect(canMorphOpen({ source: thumb })).toBe(true);
  });
});

describe('closeWithMotion — an open morph whose transition cannot be skipped', () => {
  it('closes at once all the same', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    document.startViewTransition = vi.fn(() => ({ finished: new Promise(() => {}) }));
    openWithMotion({ source: thumb, update: vi.fn() });
    const update = vi.fn();
    expect(closeWithMotion({ source: thumb, frame, update })).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(CALLBACK_TIMEOUT_MS + 1);
    expect(canMorphOpen({ source: thumb })).toBe(true);
  });
});
