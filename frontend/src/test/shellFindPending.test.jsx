import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, screen,
} from '@testing-library/react';
import { openMapView } from './shellMapDoor.js';
import { resetViewport } from './askViewport.js';
import { MAP_PANE, matrixCtx, renderAskShell } from './askShellHarness.jsx';
import { NOW, readyResponse, settings } from './askFixtures.js';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';

/**
 * Escape while Find's chunk has NOT arrived, through the real shell. `PlanSearch` is replaced by a component that
 * suspends forever, so the shell's Suspense fallback is what stands. Without a dialog there, Escape fell through to
 * the map view and closed it, leaving Find to open later over This week.
 */
vi.mock('../components/PlanSearch.jsx', () => ({
  default: () => { throw new Promise(() => {}); },
}));
vi.mock('../api/almanacApi.js', () => ({
  getAlmanac: vi.fn(() => Promise.resolve({
    builtFor: '2026-10-05', bands: null, counts: null, conditions: [], entries: [],
  })),
  ALMANAC_DAYS: 90,
}));
vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getReady: vi.fn(),
  ask: vi.fn(),
  getAskSettings: vi.fn(),
}));
import { getAskSettings, getReady } from '../api/askApi.js';

const fallback = () => screen.queryByTestId('plan-search-fallback');
const mapShown = () => !screen.getByTestId('map-screen').hasAttribute('hidden');

/** The shell with its Find button and key handler ready. */
async function mount() {
  renderAskShell({ width: 1280, ctx: matrixCtx(), props: { mapPane: MAP_PANE } });
  await screen.findByTestId('wf-heat-strip');
  await act(async () => {});
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  vi.resetAllMocks();
  getReady.mockResolvedValue(readyResponse());
  getAskSettings.mockResolvedValue(settings());
  installBackBrowser();
});

afterEach(() => {
  cleanup();
  uninstallBackBrowser();
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetViewport();
});

describe('Escape while Find is still loading', () => {
  it('⚠️ over the map cancels Find and keeps the map; the next Escape closes the map', async () => {
    await mount();
    openMapView();
    const findButton = screen.getByTestId('map-screen-find');
    findButton.focus();
    fireEvent.click(findButton);
    await act(async () => {});
    expect(fallback()).toBeInTheDocument();

    fireEvent.keyDown(findButton, { key: 'Escape' });

    expect(fallback()).toBeNull();
    expect(mapShown()).toBe(true);
    expect(document.activeElement).toBe(findButton);

    fireEvent.keyDown(findButton, { key: 'Escape' });
    expect(mapShown()).toBe(false);
  });

  it('⚠️ a ⌘K open with focus on <body> is cancelled the same way, keeping the map', async () => {
    await mount();
    openMapView();
    act(() => { document.activeElement.blur(); });
    fireEvent.keyDown(document.body, { key: 'k', metaKey: true });
    await act(async () => {});
    expect(fallback()).toBeInTheDocument();
    expect(document.activeElement).toBe(document.body);

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(fallback()).toBeNull();
    expect(mapShown()).toBe(true);
  });

  it('cancels Find on This week', async () => {
    await mount();
    fireEvent.click(screen.getByTestId('window-first-search'));
    await act(async () => {});
    expect(fallback()).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(fallback()).toBeNull();
  });
});
