/** Ask's sheet chunk fails to load: closing the failure never leaves focus on <body>. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { MAP_PANE, registerAskShellLifecycle, renderAskShell } from './askShellHarness.jsx';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { CHUNK_GONE, expectFailedDialog, nextFrame } from './lazyFailureKit.js';

vi.mock('../components/ask/AskSheet.jsx', () => { throw new Error(CHUNK_GONE); });
vi.mock('../api/almanacApi.js', () => ({ getAlmanac: vi.fn(() => new Promise(() => {})), ALMANAC_DAYS: 90 }));
vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()), getReady: vi.fn(), ask: vi.fn(), getAskSettings: vi.fn(),
}));

registerAskShellLifecycle();

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  installBackBrowser();
});
afterEach(() => { uninstallBackBrowser(); });

const bar = () => screen.getByTestId('ask-bar');

/** Opens with a bare click: nothing holds focus, as when the inert app has blurred the trigger in a browser. */
async function openFailingAsk() {
  await act(async () => { fireEvent.click(bar()); });
  return expectFailedDialog('Ask PhotoCast');
}

const expectClosedOntoTheBar = async () => {
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ask PhotoCast' })).toBeNull());
  expect(bar()).toHaveFocus();
  await nextFrame();
  act(() => { bar().blur(); });
};

const ROUTES = [
  ['its ✕', () => fireEvent.click(screen.getByRole('button', { name: 'Close Ask PhotoCast' }))],
  ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
];

describe('an Ask sheet chunk that fails to load', () => {
  it.each(ROUTES)('closes with %s onto the Ask bar, the first time and the second', async (_route, close) => {
    renderAskShell({ width: 390, props: { mapPane: MAP_PANE, onOpenMapTab: vi.fn() } });
    await screen.findByTestId('ask-bar');

    await openFailingAsk();
    await act(async () => { close(); });
    await expectClosedOntoTheBar();

    await openFailingAsk();
    await act(async () => { close(); });
    await expectClosedOntoTheBar();
  });
});
