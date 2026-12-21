import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import App from '../App.jsx';
import { resetLinkTokenForTests } from '../utils/oneTimeLinkToken.js';
import { resetInviteTokenForTests } from '../utils/inviteLinkToken.js';

/**
 * What `App` wires to the settings dialog (shell-app-split-plan.md, step A6), written against the code before
 * the dialog's state moved into `hooks/useSettingsDialog.js` and its JSX into `components/app/SettingsDialogHost.jsx`.
 * The shell, the briefing provider and the dialog itself are stand-ins that record what `App` hands them;
 * `requestIdleCallback` is held so the warm-up can be seen not to run before first paint.
 */

const seen = vi.hoisted(() => ({ modal: null, provider: null, closeFocus: null }));

vi.mock('../utils/settingsModalChunk.js', () => ({
  loadSettingsModal: vi.fn(() => Promise.resolve({
    default: (props) => {
      seen.modal = props;
      return (
        <div role="dialog" aria-label="Settings stub">
          <button type="button" onClick={props.onClose}>Close stub</button>
          <button type="button" onClick={props.onSubRegionsSaved}>Save picks stub</button>
          <button type="button" onClick={props.onDriveTimesRefreshed}>Refresh drive times stub</button>
          <button type="button" onClick={() => props.onDriveTimesRecalculated('2026-01-01T00:00:00')}>
            Recalculated drive times stub
          </button>
        </div>
      );
    },
  })),
  warmSettingsModal: vi.fn(),
}));
vi.mock('../components/WindowFirstShell.jsx', () => ({
  default: ({ onOpenSettings, onSetPostcode, settingsOpen }) => (
    <div>
      <output data-testid="shell-settings-open">{String(settingsOpen)}</output>
      <button type="button" onClick={() => onOpenSettings()}>Open settings</button>
      <button type="button" onClick={() => onSetPostcode(seen.closeFocus)}>Set postcode</button>
    </div>
  ),
}));
vi.mock('../context/WindowFirstBriefingContext.jsx', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    WindowFirstBriefingProvider: ({ children, ...props }) => {
      seen.provider = props;
      return <div>{children}</div>;
    },
  };
});
vi.mock('../hooks/useHealthStatus.js', () => ({
  useHealthStatus: () => ({ status: 'UP', degraded: false, services: [], checkedAt: null }),
}));
vi.mock('../api/forecastApi.js', () => ({
  fetchForecasts: vi.fn(() => Promise.resolve([])),
  fetchLocations: vi.fn(() => Promise.resolve([])),
  clearForecastDetailCache: vi.fn(),
}));
vi.mock('../api/settingsApi.js', () => ({
  getSettings: vi.fn(() => Promise.resolve({ role: 'PRO_USER' })),
  getReach: vi.fn(() => Promise.resolve({})),
}));
vi.mock('../api/lightApi.js', () => ({ getTodaysLight: vi.fn(() => Promise.resolve(null)) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn(() => Promise.resolve({ nights: [], currentNightEndsAt: null })),
  getAuroraStatus: vi.fn(() => Promise.resolve(null)),
  getAuroraAlert: vi.fn(() => Promise.resolve(null)),
}));
vi.mock('../api/nlcApi.js', () => ({ getNlcSighting: vi.fn(() => Promise.resolve(null)) }));
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn(() => Promise.resolve(null)) }));
vi.mock('../api/authApi.js', () => ({ logout: vi.fn(), refreshAccessToken: vi.fn() }));

import { warmSettingsModal } from '../utils/settingsModalChunk.js';
import { fetchForecasts } from '../api/forecastApi.js';

/** The idle callbacks the page asked for and has not yet been given. */
let idleQueue;

const flushIdle = () => act(async () => {
  const due = idleQueue;
  idleQueue = [];
  due.forEach((callback) => callback());
});

const mountApp = () => act(async () => { render(<App />); });
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
/** Mounts `App`, presses the stub shell's control, and waits for the dialog. */
const openFromShell = async (name) => {
  await mountApp();
  press(name);
  await screen.findByRole('dialog', { name: 'Settings stub' });
};

describe('App — the settings dialog wiring', () => {
  beforeEach(() => {
    idleQueue = [];
    window.requestIdleCallback = vi.fn((callback) => idleQueue.push(callback));
    window.cancelIdleCallback = vi.fn();
    window.history.replaceState(null, '', '/');
    resetLinkTokenForTests();
    resetInviteTokenForTests();
    localStorage.clear();
    localStorage.setItem('goldenhour_token', 'access');
    localStorage.setItem('goldenhour_refresh', 'refresh');
    localStorage.setItem('goldenhour_role', 'PRO_USER');
    seen.modal = null;
    seen.provider = null;
    seen.closeFocus = null;
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    delete window.requestIdleCallback;
    delete window.cancelIdleCallback;
    localStorage.clear();
  });

  it('does not warm the settings chunk before first paint', async () => {
    await mountApp();

    expect(warmSettingsModal).toHaveBeenCalledTimes(0);
  });

  it('warms the settings chunk once the page is idle', async () => {
    await mountApp();
    await flushIdle();

    expect(warmSettingsModal).toHaveBeenCalledTimes(1);
  });

  it('does not warm the settings chunk again when the dialog opens', async () => {
    await mountApp();
    await flushIdle();
    press('Open settings');
    await screen.findByRole('dialog', { name: 'Settings stub' });

    expect(warmSettingsModal).toHaveBeenCalledTimes(1);
  });

  it('the cog lands the dialog on no field', async () => {
    await openFromShell('Open settings');

    expect(seen.modal.focusField).toBe(null);
  });

  it('the cog records nothing to restore focus to', async () => {
    await openFromShell('Open settings');

    expect(seen.modal.restoreFocusFallback).toBe(null);
  });

  it('the cog tells the shell the dialog is open', async () => {
    await openFromShell('Open settings');

    expect(screen.getByTestId('shell-settings-open')).toHaveTextContent('true');
  });

  it('the postcode nudge lands the dialog on the postcode field', async () => {
    await openFromShell('Set postcode');

    expect(seen.modal.focusField).toBe('postcode');
  });

  it('the postcode nudge records its successor to restore focus to', async () => {
    const successor = () => document.body;
    seen.closeFocus = successor;
    await openFromShell('Set postcode');

    expect(seen.modal.restoreFocusFallback).toBe(successor);
  });

  it('a postcode nudge without a successor records none', async () => {
    seen.closeFocus = 'not a function';
    await openFromShell('Set postcode');

    expect(seen.modal.restoreFocusFallback).toBe(null);
  });

  /** The Map's sub-region buttons reach the dialog through the briefing provider, not the shell. */
  const openFromMap = async (successor) => {
    await mountApp();
    act(() => { seen.provider.onOpenSubRegions(successor); });
    await screen.findByRole('dialog', { name: 'Settings stub' });
  };

  it('the Map sub-region buttons land the dialog on the picker', async () => {
    await openFromMap(undefined);

    expect(seen.modal.focusField).toBe('subRegions');
  });

  it('the Map sub-region buttons record their successor', async () => {
    const successor = () => document.body;
    await openFromMap(successor);

    expect(seen.modal.restoreFocusFallback).toBe(successor);
  });

  it('the Map sub-region buttons without a successor record none', async () => {
    await openFromMap(undefined);

    expect(seen.modal.restoreFocusFallback).toBe(null);
  });

  /** Opens the dialog from the cog and closes it from its own control. */
  const openAndClose = async () => {
    await openFromShell('Open settings');
    fireEvent.click(screen.getByRole('button', { name: 'Close stub' }));
  };

  it('closing the dialog takes it down', async () => {
    await openAndClose();

    expect(screen.queryByRole('dialog', { name: 'Settings stub' })).toBe(null);
  });

  it('closing the dialog tells the shell it is shut', async () => {
    await openAndClose();

    expect(screen.getByTestId('shell-settings-open')).toHaveTextContent('false');
  });

  /** Opens from the postcode nudge, closes, and opens again from the cog. */
  const reopenFromCog = async () => {
    seen.closeFocus = () => document.body;
    await openFromShell('Set postcode');
    fireEvent.click(screen.getByRole('button', { name: 'Close stub' }));
    press('Open settings');
    await screen.findByRole('dialog', { name: 'Settings stub' });
  };

  it('a dialog opened after a postcode-landed one lands on no field', async () => {
    await reopenFromCog();

    expect(seen.modal.focusField).toBe(null);
  });

  it('a dialog opened after a postcode-landed one does not inherit its successor', async () => {
    await reopenFromCog();

    expect(seen.modal.restoreFocusFallback).toBe(null);
  });

  it('a sub-region save moves the provider\'s subRegionsVersion from 0 to 1', async () => {
    await openFromShell('Open settings');
    expect(seen.provider.subRegionsVersion).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Save picks stub' }));

    expect(seen.provider.subRegionsVersion).toBe(1);
  });

  /** Opens the dialog, presses one of its stub controls, and returns how many more forecast fetches that caused. */
  const forecastFetchesAfterPressing = async (stubName) => {
    await openFromShell('Open settings');
    const before = fetchForecasts.mock.calls.length;
    await act(async () => { press(stubName); });
    return fetchForecasts.mock.calls.length - before;
  };

  it('a sub-region save reloads the forecasts', async () => {
    expect(await forecastFetchesAfterPressing('Save picks stub')).toBe(1);
  });

  it('the dialog\'s drive-time refresh reloads the forecasts once', async () => {
    expect(await forecastFetchesAfterPressing('Refresh drive times stub')).toBe(1);
  });

  it('the dialog\'s drive-time recalculation does not reload the forecasts', async () => {
    expect(await forecastFetchesAfterPressing('Recalculated drive times stub')).toBe(0);
  });
});
