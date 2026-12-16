import {
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import {
  APPEARANCE_KEY, getPreference, getTheme, resetAppearanceForTests, resolveTheme,
  setAppearance, subscribeAppearance,
} from '../utils/appearance.js';

/** A controllable `(prefers-color-scheme: light)` list that counts its change listeners. */
function fakeMedia(matches) {
  const listeners = new Set();
  return {
    matches,
    addEventListener: vi.fn((type, fn) => listeners.add(fn)),
    removeEventListener: vi.fn((type, fn) => listeners.delete(fn)),
    count: () => listeners.size,
    fire(next) {
      this.matches = next;
      listeners.forEach((fn) => fn({ matches: next }));
    },
  };
}

let media;
beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.head.innerHTML = '<meta name="theme-color" content="#0E141B">';
  media = fakeMedia(false);
  window.matchMedia = vi.fn(() => media);
  resetAppearanceForTests();
});
afterEach(() => {
  resetAppearanceForTests();
  vi.restoreAllMocks();
});

describe('the appearance store', () => {
  it.each([
    ['system', true, 'light'],
    ['system', false, 'dark'],
    ['dark', true, 'dark'],
    ['dark', false, 'dark'],
    ['light', true, 'light'],
    ['light', false, 'light'],
  ])('preference %s on a system that is light=%s resolves to %s', (preference, systemLight, expected) => {
    media = fakeMedia(systemLight);
    window.matchMedia = vi.fn(() => media);
    localStorage.setItem(APPEARANCE_KEY, preference);
    expect(getTheme()).toBe(expected);
    expect(getPreference()).toBe(preference);
  });

  it('writes data-theme and the theme-color meta for the resolved theme, on start and on every change', () => {
    getTheme();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.querySelector('meta[name="theme-color"]').getAttribute('content')).toBe('#0E141B');
    setAppearance('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.querySelector('meta[name="theme-color"]').getAttribute('content')).toBe('#F2F5F8');
    setAppearance('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.querySelector('meta[name="theme-color"]').getAttribute('content')).toBe('#0E141B');
  });

  it('tolerates a document with no theme-color meta', () => {
    document.head.innerHTML = '';
    expect(getTheme()).toBe('dark');
  });

  it('defaults to system when nothing, or something invalid, is stored', () => {
    expect(getPreference()).toBe('system');
    resetAppearanceForTests();
    localStorage.setItem(APPEARANCE_KEY, 'mauve-theme');
    expect(getPreference()).toBe('system');
  });

  it('stores a set preference, notifies subscribers once, and ignores an unknown value', () => {
    const seen = vi.fn();
    const off = subscribeAppearance(seen);
    setAppearance('light');
    expect(localStorage.getItem(APPEARANCE_KEY)).toBe('light');
    expect(getPreference()).toBe('light');
    expect(seen).toHaveBeenCalledTimes(1);
    setAppearance('light');
    expect(seen).toHaveBeenCalledTimes(1);
    setAppearance('mauve-theme');
    expect(getPreference()).toBe('light');
    off();
    setAppearance('dark');
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('listens to the media query only under Follow system', () => {
    getTheme();
    expect(media.count()).toBe(1);
    setAppearance('dark');
    expect(media.count()).toBe(0);
    setAppearance('light');
    expect(media.count()).toBe(0);
    setAppearance('system');
    expect(media.count()).toBe(1);
    setAppearance('system');
    expect(media.count()).toBe(1);
  });

  it('follows a system change under Follow system, and ignores one under an explicit choice', () => {
    getTheme();
    media.fire(true);
    expect(getTheme()).toBe('light');
    setAppearance('dark');
    media.fire(false);
    media.fire(true);
    expect(getTheme()).toBe('dark');
  });

  it('follows another tab\'s storage event, and ignores other keys', () => {
    const seen = vi.fn();
    subscribeAppearance(seen);
    localStorage.setItem(APPEARANCE_KEY, 'light');
    window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }));
    expect(getPreference()).toBe('system');
    window.dispatchEvent(new StorageEvent('storage', { key: APPEARANCE_KEY }));
    expect(getPreference()).toBe('light');
    expect(media.count()).toBe(0);
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(getPreference()).toBe('system');
    expect(media.count()).toBe(1);
  });

  it('is fail-soft when storage is denied: reads fall back to system, writes keep the choice in memory', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    expect(getPreference()).toBe('system');
    expect(() => setAppearance('light')).not.toThrow();
    expect(getPreference()).toBe('light');
  });

  it('works where there is no matchMedia', () => {
    window.matchMedia = undefined;
    resetAppearanceForTests();
    expect(getTheme()).toBe('dark');
    expect(() => setAppearance('dark')).not.toThrow();
  });
});

describe('resolveTheme', () => {
  it.each([
    ['system', false, 'dark'],
    ['system', true, 'light'],
    ['dark', false, 'dark'],
    ['dark', true, 'dark'],
    ['light', false, 'light'],
    ['light', true, 'light'],
    ['mauve-theme', true, 'light'],
    ['mauve-theme', false, 'dark'],
  ])('preference %s, system light %s gives %s', (preference, systemLight, expected) => {
    expect(resolveTheme(preference, systemLight)).toBe(expected);
  });
});

describe('the system setting is read fresh when the preference changes (F4b review B2)', () => {
  it.each([
    [false, true, 'light'],
    [true, false, 'dark'],
  ])('Dark or Light held while the system moves (light %s to %s), then Follow system resolves %s', (before, after, expected) => {
    media = fakeMedia(before);
    window.matchMedia = vi.fn(() => media);
    setAppearance(before ? 'light' : 'dark');
    // An explicit choice holds no media listener, so the store never hears this change:
    expect(media.count()).toBe(0);
    media.fire(after);
    expect(getTheme()).toBe(before ? 'light' : 'dark');
    setAppearance('system');
    expect(getTheme()).toBe(expected);
    expect(document.documentElement.dataset.theme).toBe(expected);
    expect(media.count()).toBe(1);
  });

  it('a storage event from another tab back to Follow system reads the live system setting too', () => {
    media = fakeMedia(false);
    window.matchMedia = vi.fn(() => media);
    localStorage.setItem(APPEARANCE_KEY, 'dark');
    expect(getTheme()).toBe('dark');
    media.fire(true);
    localStorage.removeItem(APPEARANCE_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: APPEARANCE_KEY }));
    expect(getTheme()).toBe('light');
  });

  it('with storage denied the store behaves as Follow system, which the boot script matches', () => {
    media = fakeMedia(true);
    window.matchMedia = vi.fn(() => media);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(getPreference()).toBe('system');
    expect(getTheme()).toBe(resolveTheme('system', true));
  });
});
