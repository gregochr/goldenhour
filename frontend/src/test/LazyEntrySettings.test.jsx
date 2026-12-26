import './appApiMocks.js';
import './appSettingsMocks.jsx';
import { menuRow } from './shellMapDoor.js';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  act, render, screen, fireEvent, within, waitFor,
} from '@testing-library/react';
import App from '../App.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { ukDateStrOffset } from '../utils/mapDates.js';
import {
  DERWENTWATER, holdIdle, noHomeSettings, oneWindowContext, releaseIdle, seedAuth, solarRows, stubAppData,
} from './appFixtures.js';
import { foreignModalOver } from '../utils/mapForeignModal.js';
import { foreignDialogOpen } from '../utils/shellForeignDialog.js';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { __inspectForTests } from '../utils/dialogHistory.js';

/**
 * P2d: the settings dialog is a lazy chunk. While it is held pending the page must still read as one
 * modal dialog (a placeholder `role="dialog" aria-modal="true"`), so a Plan popup cannot open under a
 * third stacked layer and the Map's foreign-dialog rules (Escape, outside press) stay quiet. The
 * placeholder takes no focus, so the real dialog still records the control that was pressed.
 * The App harness is `appFixtures.js` with `appApiMocks.js` and `appSettingsMocks.jsx`.
 */

const g = vi.hoisted(() => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
});
vi.mock('../utils/settingsModalChunk.js', () => ({
  // Held until the test lets it go, then the real module.
  loadSettingsModal: () => g.promise.then(() => import('../components/UserSettingsModal.jsx')),
  warmSettingsModal: () => {},
}));

// ── Harness ──────────────────────────────────────────────────────────────────

const renderApp = () => {
  seedAuth('PRO_USER');
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(oneWindowContext());
  render(<App />);
};

/** The dialogs claiming to be THE modal — the property this file exists for is that there is one. */
const modals = () => screen.queryAllByRole('dialog')
  .filter((dialog) => dialog.getAttribute('aria-modal') === 'true');

/**
 * Presses a control the way a keyboard reader does — focus first, then the activation — so each
 * dialog's own focus bookkeeping records the element that was really pressed. A bare
 * `fireEvent.click` moves no focus in jsdom, and every dialog would record `<body>` as its opener.
 */
async function press(control) {
  act(() => { control.focus(); });
  await act(async () => { fireEvent.click(control); });
}

/**
 * Waits for a dialog to take focus on opening, which `useDialogFocus` does a frame after mount.
 *
 * <p>⚠️ Spent before the next press rather than left pending: an unspent mount frame can land in
 * the middle of a later step and supply a focus assertion's expected value itself.
 */
async function tookFocus(dialog) {
  await waitFor(() => expect(dialog).toHaveFocus());
  return dialog;
}

/** Closes the settings dialog from its own ×, and lets a frame pass so nothing is still pending. */
async function closeSettings(dialog) {
  await press(within(dialog).getByRole('button', { name: 'Close Settings' }));
  await act(async () => {
    await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
  });
  expect(screen.queryByTestId('settings-modal')).toBeNull();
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
  uninstallBackBrowser();
  releaseIdle();
});

describe('the settings dialog while its chunk is pending', { shuffle: false }, () => {
  // First on purpose: the chunk gate is spent once per file, and this test leaves it pending.
  it('Back on the stand-in closes Settings before the chunk has arrived', async () => {
    const b = installBackBrowser();
    try {
      renderApp();
      await screen.findByTestId('wf-heat-strip');
      await press(menuRow('window-first-settings'));
      await screen.findByTestId('settings-fallback');
      await b.settle();
      expect(b.history.pushState).toHaveBeenCalledTimes(1);

      await b.back();

      await waitFor(() => expect(screen.queryByTestId('settings-fallback')).toBeNull());
      expect(__inspectForTests()).toMatchObject({ layers: 0, committedDepth: 0 });
    } finally {
      uninstallBackBrowser();
    }
  });

  it('stands in as the one modal, is what the shell refusals read, silences the Map, and returns focus to the cog', async () => {
    const b = installBackBrowser();
    renderApp();
    await screen.findByTestId('wf-heat-strip');
    const cog = screen.getByTestId('masthead-menu-button');
    await press(menuRow('window-first-settings'));

    const fallback = await screen.findByTestId('settings-fallback');
    expect(screen.queryByTestId('settings-modal')).toBeNull();
    expect(modals()).toEqual([fallback]);
    // The placeholder must not take focus: the real dialog records the opener when it mounts.
    expect(fallback).not.toHaveFocus();
    expect(fallback.contains(document.activeElement)).toBe(false);
    // The Map's Escape and outside-press rules read this predicate.
    expect(foreignModalOver(null)).toBe(true);

    // Every refusal the shell makes (a popup's chips, search, `/`, Ask's openers) asks this, and it
    // reads the DOM: with the placeholder up it must say a foreign modal is over the shell.
    expect(foreignDialogOpen(screen.getByTestId('window-first-shell'))).toBe(true);

    // The chunk arrives: the real dialog replaces the placeholder, and is still the one modal.
    await act(async () => { g.resolve(); });
    const dialog = await screen.findByTestId('settings-modal');
    expect(screen.queryByTestId('settings-fallback')).toBeNull();
    await tookFocus(dialog);
    expect(modals()).toEqual([dialog]);
    // The real dialog took over the stand-in's history entry (a same-depth swap): one push, no traversal.
    await b.settle();
    expect(b.history.pushState).toHaveBeenCalledTimes(1);
    expect(b.history.go).not.toHaveBeenCalled();
    expect(__inspectForTests()).toMatchObject({ layers: 1, committedDepth: 1 });

    await closeSettings(dialog);
    await waitFor(() => expect(cog).toHaveFocus());
    expect(foreignModalOver(null)).toBe(false);
    uninstallBackBrowser();
  });
});