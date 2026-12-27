import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import SettingsDialogHost from '../components/app/SettingsDialogHost.jsx';

/**
 * A settings chunk that fails to load (a stale tab after a deploy, an offline PWA), through the host alone
 * (shell-app-split-plan.md, step A6): the overlay names Settings and its Dismiss control calls the host's `onClose`.
 */

vi.mock('../utils/settingsModalChunk.js', async () => {
  const { default: asChunkLoad } = await import('../utils/chunkLoad.js');
  return { loadSettingsModal: () => asChunkLoad(Promise.reject(new Error('chunk gone'))) };
});

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  act(() => { cleanup(); });
  vi.restoreAllMocks();
});

describe('SettingsDialogHost when the chunk fails', () => {
  const host = (onClose, restoreFocusFallback = null) => (
    <SettingsDialogHost
      focusField={null}
      restoreFocusFallback={restoreFocusFallback}
      onClose={onClose}
      startSettingsRead={vi.fn()}
      onHomeSaved={vi.fn()}
      onDriveTimesRecalculated={vi.fn()}
      onDriveTimesRefreshed={vi.fn()}
      onSignOut={vi.fn()}
      onSubRegionsSaved={vi.fn()}
    />
  );
  const mount = async (onClose) => {
    await act(async () => { render(host(onClose)); });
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

  it('closes to the fallback when nothing held the opener', async () => {
    function Opening() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button type="button" data-testid="fallback">Menu</button>
          {open && host(() => setOpen(false), () => screen.getByTestId('fallback'))}
        </>
      );
    }
    await act(async () => { render(<Opening />); });

    await act(async () => { fireEvent.click(await screen.findByTestId('chunk-error-close')); });

    expect(screen.queryByTestId('chunk-error')).toBeNull();
    expect(screen.getByTestId('fallback')).toHaveFocus();
  });
});
