/**
 * `mapFilterStorage` — the map's localStorage filter keys, read and written fail-soft (a storage-denied browser
 * throws `SecurityError` on bare access, and several reads happen during render).
 */
import {
  describe, it, expect, afterEach, vi,
} from 'vitest';
import { readMapFilter, writeMapFilter, clearMapFilter } from '../utils/mapFilterStorage.js';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

function denyStorage() {
  const deny = () => { throw new DOMException('denied', 'SecurityError'); };
  vi.stubGlobal('localStorage', { getItem: deny, setItem: deny, removeItem: deny });
}

describe('mapFilterStorage', () => {
  it('round-trips a value and clears it', () => {
    writeMapFilter('mapFilterMinStars', '3');
    expect(readMapFilter('mapFilterMinStars')).toBe('3');

    clearMapFilter('mapFilterMinStars');
    expect(readMapFilter('mapFilterMinStars')).toBeNull();
  });

  it('reads null for a key never written', () => {
    expect(readMapFilter('nothing-here')).toBeNull();
  });

  it('reads null when storage throws', () => {
    denyStorage();
    expect(readMapFilter('k')).toBeNull();
  });

  it('swallows a throwing write', () => {
    denyStorage();
    expect(() => writeMapFilter('k', 'v')).not.toThrow();
  });

  it('swallows a throwing clear', () => {
    denyStorage();
    expect(() => clearMapFilter('k')).not.toThrow();
  });
});
