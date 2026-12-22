import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  act, cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import SettingsDialogHost from '../components/app/SettingsDialogHost.jsx';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';

/**
 * The settings dialog's mount while its chunk has not arrived (shell-app-split-plan.md, step A6): the chunk never
 * resolves, so the stand-in stays. The arrived chunk is `SettingsDialogHost.test.jsx`'s.
 */

vi.mock('../utils/settingsModalChunk.js', () => ({
  loadSettingsModal: () => new Promise(() => {}),
}));

const handlers = () => ({
  onClose: vi.fn(),
  startSettingsRead: vi.fn(),
  onHomeSaved: vi.fn(),
  onDriveTimesRecalculated: vi.fn(),
  onDriveTimesRefreshed: vi.fn(),
  onSignOut: vi.fn(),
  onSubRegionsSaved: vi.fn(),
});

afterEach(() => {
  act(() => { cleanup(); });
  uninstallBackBrowser();
});

describe('SettingsDialogHost while the chunk is pending', () => {
  it('shows the settings stand-in', () => {
    render(<SettingsDialogHost focusField={null} restoreFocusFallback={null} {...handlers()} />);

    expect(screen.getByTestId('settings-fallback')).toBeInTheDocument();
  });

  it('labels the stand-in Settings', () => {
    render(<SettingsDialogHost focusField={null} restoreFocusFallback={null} {...handlers()} />);

    expect(screen.getByRole('dialog', { name: 'Settings' })).toHaveAttribute('aria-modal', 'true');
  });

  it('closes through the stand-in when Back is pressed', async () => {
    const browser = installBackBrowser();
    const props = handlers();
    render(<SettingsDialogHost focusField={null} restoreFocusFallback={null} {...props} />);
    await browser.settle();

    await browser.back();

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('closes through the stand-in when Escape is pressed', () => {
    const props = handlers();
    render(<SettingsDialogHost focusField={null} restoreFocusFallback={null} {...props} />);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});
