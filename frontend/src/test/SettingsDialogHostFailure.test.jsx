import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import SettingsDialogHost from '../components/app/SettingsDialogHost.jsx';

/**
 * A settings chunk that fails to load (a stale tab after a deploy, an offline PWA), through the host alone
 * (shell-app-split-plan.md, step A6): the overlay names Settings and its Dismiss control calls the host's `onClose`.
 */

vi.mock('../utils/settingsModalChunk.js', () => ({
  loadSettingsModal: () => Promise.reject(new Error('chunk gone')),
}));

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  act(() => { cleanup(); });
  vi.restoreAllMocks();
});

describe('SettingsDialogHost when the chunk fails', () => {
  const mount = async (onClose) => {
    await act(async () => {
      render(
        <SettingsDialogHost
          focusField={null}
          restoreFocusFallback={null}
          onClose={onClose}
          startSettingsRead={vi.fn()}
          onHomeSaved={vi.fn()}
          onDriveTimesRecalculated={vi.fn()}
          onDriveTimesRefreshed={vi.fn()}
          onSignOut={vi.fn()}
          onSubRegionsSaved={vi.fn()}
        />,
      );
    });
  };

  it('names Settings in the failure overlay', async () => {
    await mount(vi.fn());

    expect(await screen.findByTestId('chunk-error')).toHaveTextContent("Couldn't load Settings. Check your connection, then reload.");
  });

  it('shows the failure in a modal dialog named Settings', async () => {
    await mount(vi.fn());

    expect(await screen.findByRole('dialog', { name: 'Settings' })).toHaveAttribute('aria-modal', 'true');
  });

  it('dismisses the failure through the host\'s onClose', async () => {
    const onClose = vi.fn();
    await mount(onClose);

    fireEvent.click(await screen.findByTestId('chunk-error-close'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
