/** Find's chunk fails to load (a stale tab after a deploy): only Find fails, and it closes like any dialog. */
import { openMapView } from './shellMapDoor.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { MAP_PANE, registerAskShellLifecycle, renderAskShell } from './askShellHarness.jsx';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { CHUNK_GONE, expectFailedDialog, nextFrame, pressFocused } from './lazyFailureKit.js';

vi.mock('../components/PlanSearch.jsx', () => { throw new Error(CHUNK_GONE); });
vi.mock('../api/almanacApi.js', () => ({ getAlmanac: vi.fn(() => new Promise(() => {})), ALMANAC_DAYS: 90 }));
vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()), getReady: vi.fn(), ask: vi.fn(), getAskSettings: vi.fn(),
}));

registerAskShellLifecycle();

let browser;
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  browser = installBackBrowser();
});
afterEach(() => { uninstallBackBrowser(); });

const findButton = () => screen.getByTestId('window-first-search');

async function openFailingFind() {
  renderAskShell({ width: 1280, props: { mapPane: MAP_PANE, onOpenMapTab: vi.fn() } });
  await screen.findByTestId('window-first-shell');
  await pressFocused(findButton());
  return expectFailedDialog('Search');
}

const expectClosed = async () => {
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull());
  await waitFor(() => expect(findButton()).toHaveFocus());
};

describe('a Find chunk that fails to load', () => {
  it('fails in its own dialog, leaving the screen standing', async () => {
    await openFailingFind();
    expect(screen.getByTestId('this-week')).toBeInTheDocument();
    expect(screen.queryByTestId('plan-error')).toBeNull();
  });

  it('closes with its ✕, hands focus back to Find, and fails the same clean way again', async () => {
    await openFailingFind();
    await pressFocused(screen.getByRole('button', { name: 'Close Search' }));
    await expectClosed();
    await nextFrame();

    await pressFocused(findButton());
    await expectFailedDialog('Search');
    expect(screen.getAllByTestId('chunk-error')).toHaveLength(1);
  });

  it('closes on Escape', async () => {
    await openFailingFind();
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    await expectClosed();
  });

  it('closes on Back, which is the shell\'s own layer for Find', async () => {
    await openFailingFind();
    await browser.settle();
    await browser.back();
    await expectClosed();
    expect(screen.getByTestId('this-week')).toBeInTheDocument();
  });

  it('closes alone over the map view, which stays open', async () => {
    renderAskShell({ width: 1280, props: { mapPane: MAP_PANE, onOpenMapTab: vi.fn() } });
    openMapView();
    const viewFind = await screen.findByTestId('map-screen-find');
    await pressFocused(viewFind);
    await expectFailedDialog('Search');

    await act(async () => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    await waitFor(() => expect(screen.queryByTestId('chunk-error')).toBeNull());
    expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
    await waitFor(() => expect(viewFind).toHaveFocus());
  });
});
