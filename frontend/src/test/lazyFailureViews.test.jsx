/** The map view's and Operations' chunks fail to load: the view says so, and its own way out still works. */
import { openMapView } from './shellMapDoor.js';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { buildMapPane, buildOperationsPane } from '../components/app/appPanes.jsx';
import { registerAskShellLifecycle, renderAskShell } from './askShellHarness.jsx';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { CHUNK_GONE, failureFor } from './lazyFailureKit.js';

vi.mock('../components/WindowFirstMapPane.jsx', () => { throw new Error(CHUNK_GONE); });
vi.mock('../components/ManageView.jsx', () => { throw new Error(CHUNK_GONE); });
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

const mapPane = () => buildMapPane({
  dateDomain: { visibleLocations: [], allDates: [] }, handoffs: {}, forecasts: {}, reader: {},
});
const viewClosed = () => screen.getByTestId('map-screen').hasAttribute('hidden');

async function openFailingMap() {
  renderAskShell({ width: 1280, props: { mapPane: mapPane(), onOpenMapTab: vi.fn() } });
  await screen.findByTestId('window-first-shell');
  openMapView();
  const view = await screen.findByTestId('map-screen');
  const failure = await within(view).findByRole('alert');
  expect(failure).toHaveTextContent(failureFor('the map'));
  expect(within(view).getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  expect(screen.getByTestId('this-week')).toBeInTheDocument();
  expect(screen.queryByTestId('plan-error')).toBeNull();
}

describe('a map chunk that fails to load', () => {
  it('closes back to This week with the view\'s own ✕, and fails the same way when reopened', async () => {
    await openFailingMap();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Close the map' })); });
    await waitFor(() => expect(viewClosed()).toBe(true));
    expect(screen.getByTestId('this-week')).toBeInTheDocument();

    openMapView();
    expect(await within(screen.getByTestId('map-screen')).findByRole('alert')).toHaveTextContent(failureFor('the map'));
  });

  it('closes on Escape', async () => {
    await openFailingMap();
    await act(async () => {
      screen.getByTestId('map-screen-title').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await waitFor(() => expect(viewClosed()).toBe(true));
  });

  it('closes on Back, which the view still holds its history entry for', async () => {
    await openFailingMap();
    await browser.settle();
    await browser.back();
    await waitFor(() => expect(viewClosed()).toBe(true));
    expect(screen.getByTestId('this-week')).toBeInTheDocument();
  });
});

describe('an Operations chunk that fails to load', () => {
  it('says so under the Operations heading, and "‹ PhotoCast" still leaves for This week', async () => {
    const onCloseOperations = vi.fn();
    const operationsPane = buildOperationsPane({ forecasts: { refresh: vi.fn() } });
    const { rerenderShell } = renderAskShell({
      width: 1280, props: { operationsPane, operationsOpen: true, onCloseOperations },
    });

    const screenNode = await screen.findByTestId('operations-screen');
    expect(await within(screenNode).findByRole('alert')).toHaveTextContent(failureFor('Operations'));
    expect(within(screenNode).getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(screen.queryByTestId('plan-error')).toBeNull();

    fireEvent.click(screen.getByTestId('operations-back'));
    expect(onCloseOperations).toHaveBeenCalledTimes(1);
    rerenderShell({ operationsPane, operationsOpen: false, onCloseOperations });
    expect(screen.queryByTestId('operations-screen')).toBeNull();
    expect(screen.getByTestId('this-week')).toBeVisible();
  });
});
