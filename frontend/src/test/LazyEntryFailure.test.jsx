import './appApiMocks.js';
import './appSettingsMocks.jsx';
import { menuRow } from './shellMapDoor.js';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  act, render, screen, fireEvent, waitFor,
} from '@testing-library/react';
import App from '../App.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { ukDateStrOffset } from '../utils/mapDates.js';
import {
  DERWENTWATER, holdIdle, noHomeSettings, oneWindowContext, releaseIdle, seedAuth, solarRows, stubAppData,
} from './appFixtures.js';

/**
 * P2d: a settings chunk that fails to load (a stale tab after a deploy, an offline PWA) shows the
 * `ChunkErrorBoundary` over the page instead of unmounting the root, and its Close leaves the Plan
 * as it was. The App harness is `appFixtures.js` with `appApiMocks.js` and `appSettingsMocks.jsx`.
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

const renderApp = () => {
  seedAuth('PRO_USER');
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(oneWindowContext());
  render(<App />);
};

/**
 * Presses a control the way a keyboard reader does — focus first, then the activation — so each
 * dialog's own focus bookkeeping records the element that was really pressed. A bare
 * `fireEvent.click` moves no focus in jsdom, and every dialog would record `<body>` as its opener.
 */
async function press(control) {
  act(() => { control.focus(); });
  await act(async () => { fireEvent.click(control); });
}

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '';
  // TOMORROW, by `App`'s own helper, so no assertion depends on the time of day the suite runs.
  stubAppData({
    forecasts: solarRows(DERWENTWATER, [ukDateStrOffset(1)]),
    locations: DERWENTWATER,
    settings: noHomeSettings('PRO_USER'),
  });
  holdIdle();
});

afterEach(() => {
  vi.restoreAllMocks();
  releaseIdle();
});

describe('the settings dialog when its chunk fails', () => {
  it('shows the error boundary, keeps the Plan, and closes cleanly', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderApp();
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