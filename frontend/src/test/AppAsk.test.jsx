import './appApiMocks.js';
import './appViewStubMocks.jsx';
import './appHealthStubMock.js';
import './appHandoffPaneMock.jsx';
import { mapOffered } from './shellMapDoor.js';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from '../App.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { ukDateStrOffset } from '../utils/mapDates.js';
import { setRewind } from '../utils/rewind.js';
import { installViewport, resetViewport } from './askViewport.js';
import { settings } from './askFixtures.js';
import {
  DERWENTWATER, emptyBriefingContext, noHomeSettings, seedAuth, solarRows, stubAppData,
} from './appFixtures.js';
import { ask, getAskSettings, getReady } from '../api/askApi.js';

/**
 * Where Ask PhotoCast is mounted: `App.jsx` puts `AskProvider` inside the briefing provider and
 * around the shell, and does NOT mount it under an admin's rewind (F1b). The rule is the app's, so
 * it is tested at the app: a rewound page makes no `GET /api/user/settings/ask` (the axios
 * interceptor would stamp the rewound clock on it) and draws no Ask surface.
 *
 * Mocks: `appApiMocks.js` for every API module the authenticated app fetches from, the briefing context
 * stubbed (its real provider is exercised by its own suites) and the heavy map pane cut down to a stub
 * that prints the two props this file reads.
 */

vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getReady: vi.fn(),
  ask: vi.fn(),
  getAskSettings: vi.fn(),
}));

import { findAskSheet } from './findAskSheet.js';

const REWIND_TO = '2026-10-04T04:58:00Z';

function renderApp(role = 'ADMIN') {
  seedAuth(role);
  // The briefing context is spied, so the reader's role reaches Ask as its `isPro`, as the real one derives it.
  const isPro = role === 'PRO_USER' || role === 'ADMIN';
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue({ ...emptyBriefingContext(), isPro, isLiteUser: !isPro });
  return render(<App />);
}

describe('App — where Ask PhotoCast is mounted', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubAppData({
      forecasts: solarRows(DERWENTWATER, [ukDateStrOffset(1)]), locations: DERWENTWATER, settings: noHomeSettings('ADMIN'), reach: { reach: [] },
    });
    getAskSettings.mockResolvedValue(settings());
    getReady.mockResolvedValue({ scope: 'all', questions: [] });
    installViewport(390);
  });

  afterEach(() => {
    act(() => setRewind(null));
    localStorage.clear();
    vi.restoreAllMocks();
    resetViewport();
  });

  it('live, the provider is mounted: the settings are read once and the bar appears', async () => {
    renderApp('PRO_USER');
    expect(await screen.findByTestId('ask-bar')).toBeEnabled();
    expect(getAskSettings).toHaveBeenCalledTimes(1);
  });

  it('a LITE reader sees the whole tree locked: the bar opens the upsell and no Ask request is made', async () => {
    renderApp('LITE_USER');

    const bar = await screen.findByTestId('ask-bar');
    expect(bar).toBeEnabled();
    expect(screen.getByTestId('ask-bar-upsell')).toHaveTextContent('Pro');
    expect(bar.closest('.wf-lens-locked')).toBeNull();
    fireEvent.click(bar);
    await act(async () => {});
    expect(await screen.findByTestId('wf-ask-upsell')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Ask PhotoCast' })).toBeNull();
    // The settings read (open to every role) says whether the flag is on; nothing else is asked.
    expect(getAskSettings).toHaveBeenCalledTimes(1);
    expect(getReady).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });

  it('rewound, the settings read NEVER fires and no Ask surface exists, on the phone', async () => {
    act(() => setRewind(REWIND_TO));
    renderApp('ADMIN');
    await mapOffered();
    await act(async () => {});
    expect(getAskSettings).not.toHaveBeenCalled();
    expect(getReady).not.toHaveBeenCalled();
    expect(screen.queryByTestId('ask-bar')).toBeNull();
  });

  it('rewound, no Ask surface exists on the tablet either', async () => {
    installViewport(800);
    act(() => setRewind(REWIND_TO));
    renderApp('ADMIN');
    await mapOffered();
    await act(async () => {});
    expect(getAskSettings).not.toHaveBeenCalled();
    expect(screen.queryByTestId('ask-field')).toBeNull();
  });

  it('rewound, no field, no dock and no `/` on a desktop either', async () => {
    installViewport(1280);
    act(() => setRewind(REWIND_TO));
    renderApp('ADMIN');
    await mapOffered();
    await act(async () => {});
    expect(getAskSettings).not.toHaveBeenCalled();
    expect(screen.queryByTestId('ask-field')).toBeNull();
    const press = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
    fireEvent(document, press);
    expect(press.defaultPrevented).toBe(false);
    expect(screen.queryByTestId('ask-dock')).toBeNull();
  });

  it('live on a desktop, the field opens the dock and `/` focuses it — with the footer and the banners still live', async () => {
    installViewport(1280);
    renderApp('PRO_USER');
    // The app opens on the Map at this width, which draws no footer: Plan is where it is.
    fireEvent.click(await screen.findByTestId('this-week-heading'));
    fireEvent.click(await screen.findByTestId('ask-field'));
    const dock = await screen.findByRole('complementary', { name: 'Ask PhotoCast' });
    expect(screen.queryByRole('dialog')).toBeNull();
    // Not modal: nothing outside the dock is made inert by it.
    expect(screen.getByRole('link', { name: 'Instagram' }).closest('[inert]')).toBeNull();
    expect(dock.closest('[inert]')).toBeNull();

    fireEvent.click(screen.getByTestId('ask-dock-close'));
    expect(screen.queryByTestId('ask-dock')).toBeNull();
    const press = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
    fireEvent(document, press);
    expect(press.defaultPrevented).toBe(true);
    expect(await screen.findByTestId('ask-dock')).toBeInTheDocument();
    expect(screen.getByTestId('ask-input')).toHaveFocus();
  });

  it('entering a rewind takes Ask away, and returning to live brings it back with a fresh read', async () => {
    renderApp('ADMIN');
    expect(await screen.findByTestId('ask-bar')).toBeInTheDocument();
    expect(getAskSettings).toHaveBeenCalledTimes(1);

    act(() => setRewind(REWIND_TO));
    await screen.findByTestId('rewind-pill');
    // Settled first: a provider that WAS mounted would only have started its read by now.
    await act(async () => {});
    expect(screen.queryByTestId('ask-bar')).toBeNull();
    expect(getAskSettings).toHaveBeenCalledTimes(1);

    await act(async () => { fireEvent.click(screen.getByTestId('rewind-pill-exit')); });
    expect(await screen.findByTestId('ask-bar')).toBeInTheDocument();
    await waitFor(() => expect(getAskSettings).toHaveBeenCalledTimes(2));
  });

  it('with the sheet open, the footer and the banners are as dead as the shell: the whole app container is inert', async () => {
    renderApp('PRO_USER');
    fireEvent.click(await screen.findByTestId('ask-bar'));
    const sheet = await findAskSheet();

    const footerLink = screen.getByRole('link', { name: 'Instagram' });
    expect(footerLink.closest('[inert]')).not.toBeNull();
    expect(sheet.closest('[inert]')).toBeNull();

    fireEvent.click(screen.getByTestId('bottom-sheet-close'));
    expect(footerLink.closest('[inert]')).toBeNull();
  });
});
