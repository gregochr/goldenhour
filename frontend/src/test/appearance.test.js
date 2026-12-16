import {
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import {
  APPEARANCE_KEY, PREFERENCES, THEME_LOCK, getPreference, getTheme, resetAppearanceForTests, resolveTheme,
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

describe('F4a appearance store (the theme is locked to dark)', () => {
  it('holds the lock constant that F4b deletes', () => {
    expect(THEME_LOCK).toBe('dark');
  });

  it.each(PREFERENCES)('resolves to dark under preference %s on a light system', (preference) => {
    media = fakeMedia(true);
    window.matchMedia = vi.fn(() => media);
    localStorage.setItem(APPEARANCE_KEY, preference);
    expect(getTheme()).toBe('dark');
    expect(getPreference()).toBe(preference);
  });

  it('resolves to dark under every preference on a dark system', () => {
    PREFERENCES.forEach((preference) => {
      resetAppearanceForTests();
      localStorage.setItem(APPEARANCE_KEY, preference);
      expect(getTheme()).toBe('dark');
    });
  });

  it('writes data-theme and leaves the theme-color meta on the dark background', () => {
    getTheme();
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

  it('survives a system change under Follow system (still dark: the lock holds)', () => {
    getTheme();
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
  ])('unlocked: preference %s, system light %s gives %s', (preference, systemLight, expected) => {
    expect(resolveTheme(preference, systemLight, null)).toBe(expected);
  });

  it('is dark for every combination under the F4a lock (the default)', () => {
    PREFERENCES.forEach((preference) => [false, true].forEach((light) => {
      expect(resolveTheme(preference, light)).toBe('dark');
    }));
  });
});
