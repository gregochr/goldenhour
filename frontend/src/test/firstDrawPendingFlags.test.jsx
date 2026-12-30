import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { WarningsProvider, useWarnings } from '../context/WarningsContext.jsx';
import useReaderSettings from '../hooks/useReaderSettings.js';
import { getWarnings } from '../api/warningsApi.js';
import { getSettings } from '../api/settingsApi.js';

vi.mock('../api/warningsApi.js', () => ({ getWarnings: vi.fn() }));
vi.mock('../api/settingsApi.js', () => ({
  getSettings: vi.fn(), saveMapTideMode: vi.fn(), markPlacesHintDismissed: vi.fn(),
}));

afterEach(() => { vi.resetAllMocks(); });

/** A promise with its settlers, so a test can look before the answer and after it. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const OUTCOMES = [
  ['answers', (d) => d.resolve({ enabled: false })],
  ['fails', (d) => d.reject(new Error('no'))],
];

describe('the pending flags This week\'s first drawing waits on', () => {
  it.each(OUTCOMES)('warnings are pending until the first request %s', async (_, settle) => {
    const request = deferred();
    getWarnings.mockReturnValue(request.promise);
    const { result } = renderHook(() => useWarnings(), {
      wrapper: ({ children }) => <WarningsProvider>{children}</WarningsProvider>,
    });
    expect(result.current.pending).toBe(true);

    await act(async () => { settle(request); });

    expect(result.current.pending).toBe(false);
  });

  it('warnings are never pending outside a provider', () => {
    expect(renderHook(() => useWarnings()).result.current.pending).toBe(false);
  });

  it.each(OUTCOMES)('settings are pending until the mount read %s', async (_, settle) => {
    const request = deferred();
    getSettings.mockReturnValue(request.promise);
    const { result } = renderHook(() => useReaderSettings());
    expect(result.current.settingsPending).toBe(true);

    await act(async () => { settle(request); });

    expect(result.current.settingsPending).toBe(false);
  });
});
