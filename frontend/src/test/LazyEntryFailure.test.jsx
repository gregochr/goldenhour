import './appApiMocks.js';
import './appSettingsMocks.jsx';
import { menuRow } from './shellMapDoor.js';
import { describe, it, expect, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { press } from './appSettingsActions.js';
import { installSettingsAppHarness, renderSettingsApp } from './appSettingsHarness.jsx';

/**
 * P2d: a settings chunk that fails to load (a stale tab after a deploy, an offline PWA) shows the
 * `ChunkErrorBoundary` over the page instead of unmounting the root, and its Close leaves the Plan
 * as it was. The App harness is `appSettingsHarness.jsx`.
 */

const g = vi.hoisted(() => {
  let reject;
  const promise = new Promise((res, rej) => { reject = rej; });
  promise.catch(() => {});
  return { promise, reject };
});
vi.mock('../utils/settingsModalChunk.js', () => ({
  loadSettingsModal: () => g.promise,
  warmSettingsModal: () => {},
}));

// ── Harness ──────────────────────────────────────────────────────────────────

installSettingsAppHarness();

describe('the settings dialog when its chunk fails', () => {
  it('shows the error boundary, keeps the Plan, and closes cleanly', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderSettingsApp();
    await screen.findByTestId('wf-heat-strip');
    await press(menuRow('window-first-settings'));
    await screen.findByTestId('settings-fallback');

    await act(async () => { g.reject(new Error('Failed to fetch dynamically imported module')); });
    const failure = await screen.findByTestId('chunk-error');
    expect(screen.getByRole('dialog', { name: 'Settings' })).toContainElement(failure);
    expect(screen.getByTestId('chunk-error-reload')).toBeInTheDocument();
    expect(screen.queryByTestId('plan-error')).toBeNull();
    expect(screen.getByTestId('wf-heat-strip')).toBeInTheDocument();

    await press(screen.getByTestId('chunk-error-close'));
    await waitFor(() => expect(screen.queryByTestId('chunk-error')).toBeNull());
    expect(screen.getByTestId('wf-heat-strip')).toBeInTheDocument();
  });
});