import {
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import { act, renderHook } from '@testing-library/react';

import { APPEARANCE_KEY, resetAppearanceForTests, setAppearance } from '../utils/appearance.js';
import { useTheme } from '../hooks/useTheme.js';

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
const mount = (preference, systemLight) => {
  localStorage.clear();
  if (preference) localStorage.setItem(APPEARANCE_KEY, preference);
  media = fakeMedia(systemLight);
  window.matchMedia = vi.fn(() => media);
  resetAppearanceForTests();
  return renderHook(() => useTheme());
};

beforeEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.head.innerHTML = '<meta name="theme-color" content="#0E141B">';
});
afterEach(() => {
  resetAppearanceForTests();
  vi.restoreAllMocks();
});

describe('useTheme', () => {
  it.each([
    ['system', false, 'dark'],
    ['system', true, 'light'],
    ['dark', false, 'dark'],
    ['dark', true, 'dark'],
    ['light', false, 'light'],
    ['light', true, 'light'],
  ])('preference %s on a system that is light=%s resolves to %s', (preference, systemLight, expected) => {
    const { result } = mount(preference, systemLight);
    expect(result.current).toBe(expected);
    expect(document.documentElement.dataset.theme).toBe(expected);
    expect(document.querySelector('meta[name="theme-color"]').getAttribute('content'))
      .toBe(expected === 'light' ? '#F2F5F8' : '#0E141B');
  });

  it('rerenders when the system changes under Follow system, and not under an explicit choice', () => {
    const { result } = mount('system', false);
    act(() => media.fire(true));
    expect(result.current).toBe('light');
    act(() => setAppearance('dark'));
    expect(result.current).toBe('dark');
    expect(media.count()).toBe(0);
    act(() => media.fire(false));
    expect(result.current).toBe('dark');
    act(() => setAppearance('system'));
    expect(media.count()).toBe(1);
  });

  it('follows a storage event from another tab', () => {
    const { result } = mount('dark', false);
    act(() => {
      localStorage.setItem(APPEARANCE_KEY, 'light');
      window.dispatchEvent(new StorageEvent('storage', { key: APPEARANCE_KEY }));
    });
    expect(result.current).toBe('light');
  });
});
