import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import useSettledPress from '../hooks/useSettledPress.js';
import {
  installAddressBrowser, uninstallAddressBrowser, land, closing,
} from './addressBrowser.js';

// A waiting press listens for rewrites of the address only while it waits.

const listening = vi.hoisted(() => new Set());
vi.mock('../utils/addressWrite.js', async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    onAddressReplaced: (listener) => {
      const stop = real.onAddressReplaced(listener);
      listening.add(listener);
      return () => {
        listening.delete(listener);
        stop();
      };
    },
  };
});

let browser;

beforeEach(() => {
  vi.useFakeTimers();
  listening.clear();
  browser = installAddressBrowser({ navigation: true });
});

afterEach(() => {
  uninstallAddressBrowser();
  vi.useRealTimers();
});

describe('a waiting press stops listening', () => {
  it.each([
    ['when it has run', async () => { await land(browser); }],
    ['when another press replaces it', async (press) => {
      act(() => press.result.current(() => {}));
      await land(browser);
    }],
    ['when its component unmounts', async (press) => { press.unmount(); }],
  ])('%s', async (_name, end) => {
    const press = renderHook(() => useSettledPress());
    await closing();
    act(() => press.result.current(() => {}));
    expect(listening.size).toBe(1);

    await end(press);

    expect(listening.size).toBe(0);
  });
});
