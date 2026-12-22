import React, { useCallback, useRef } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen, within,
} from '@testing-library/react';
import { openMapView, pressMenuRow, registerMapDoor } from './shellMapDoor.js';
import { installViewport, resetViewport } from './askViewport.js';
import {
  MAP_PANE, matrixCtx, renderAskShell, shellCtx,
} from './askShellHarness.jsx';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import { AskProvider } from '../context/AskContext.jsx';
import { GuideProvider } from '../context/GuideContext.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import {
  NOW, readyResponse, settings, WHITBY,
} from './askFixtures.js';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { __inspectForTests } from '../utils/dialogHistory.js';

/**
 * Back on the Plan shell's lazy dialogs while their chunks NEVER arrive (back-closes-dialogs-plan.md, PR 2b,
 * refuter amendment 6). `PlanSearch` and `LocationFourDaySheet` are replaced by components that suspend forever, so
 * the only thing that can put a layer in the store is the shell's own registration from its derived open state: a
 * registration moved inside either lazy component would leave `layers()` at 0 and fail here. The second describe covers
 * Escape on Find's Suspense fallback while its chunk is pending: without a dialog there, Escape fell through to the map
 * view and closed it, leaving Find to open later over This week.
 */
vi.mock('../components/PlanSearch.jsx', () => ({
  default: () => { throw new Promise(() => {}); },
}));
vi.mock('../components/LocationFourDaySheet.jsx', () => ({
  default: () => { throw new Promise(() => {}); },
}));
vi.mock('../components/ask/AskSheet.jsx', () => ({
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

const layers = () => __inspectForTests().layers;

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

describe('a registration made by the shell, not by a lazy chunk', () => {
  it('Plan search registers in the commit that opens it, with its chunk still pending', async () => {
    renderAskShell({ width: 1280 });
    await screen.findByTestId('ask-field');

    fireEvent.click(screen.getByRole('button', { name: /Find a place, region or day/ }));

    expect(screen.queryByTestId('plan-search')).toBeNull();
    expect(layers()).toBe(1);
  });

  it('the location sheet registers in the commit that opens it, with its chunk still pending', async () => {
    const { rerenderShell } = renderAskShell({ width: 1280, ctx: shellCtx() });
    await screen.findByTestId('ask-field');

    rerenderShell({
      locationSheetHandoff: {
        id: WHITBY, name: 'Whitby', regionName: 'North York Moors & Coast', nonce: 1,
      },
    });

    expect(screen.queryByTestId('location-sheet')).toBeNull();
    expect(layers()).toBe(1);
  });
});

const fallback = () => screen.queryByTestId('plan-search-fallback');
const mapShown = () => !screen.getByTestId('map-screen').hasAttribute('hidden');

/** The shell with its Find button and key handler ready. */
async function mount() {
  renderAskShell({ width: 1280, ctx: matrixCtx(), props: { mapPane: MAP_PANE } });
  await screen.findByTestId('wf-heat-strip');
  await act(async () => {});
}

/** The shell under the guide and Ask providers, as `App` mounts them (see `WindowFirstShellFind.test.jsx`). */
function GuideRig() {
  const closeRef = useRef(null);
  const closeDialogs = useCallback(() => closeRef.current?.(), []);
  const register = useCallback((fn) => { closeRef.current = fn; }, []);
  return (
    <GuideProvider closeShellDialogs={closeDialogs} activeScreen="plan">
      <AskProvider>
        <WindowFirstShell
          registerOpenMap={registerMapDoor}
          registerCloseDialogs={register}
          locations={[]}
          onShowOnMap={vi.fn()}
          onSignOut={vi.fn()}
          onOpenSettings={vi.fn()}
        />
      </AskProvider>
    </GuideProvider>
  );
}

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

  it('⚠️ with the guide stacked over it, Escape closes the guide first and the stand-in next', async () => {
    installViewport(1280);
    vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(shellCtx(matrixCtx()));
    render(<GuideRig />);
    await screen.findByTestId('wf-heat-strip');
    await act(async () => {});
    fireEvent.click(screen.getByTestId('window-first-search'));
    await act(async () => {});
    expect(fallback()).toBeInTheDocument();

    pressMenuRow('masthead-menu-guide');
    expect(await screen.findByTestId('guide-dialog')).toBeInTheDocument();
    await act(async () => {});
    expect(fallback()).not.toHaveAttribute('aria-modal');

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(screen.queryByTestId('guide-dialog')).toBeNull();
    expect(fallback()).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(fallback()).toBeNull();
  });
});

describe('Escape while a sheet over the map is still loading', () => {
  it('⚠️ the location sheet: its stand-in is cancelled and the map stays', async () => {
    const { rerenderShell } = renderAskShell({ width: 1280, ctx: matrixCtx(), props: { mapPane: MAP_PANE } });
    await screen.findByTestId('wf-heat-strip');
    openMapView();
    rerenderShell({
      mapPane: MAP_PANE,
      locationSheetHandoff: {
        id: WHITBY, name: 'Whitby', regionName: 'North York Moors & Coast', nonce: 1,
      },
    });
    await act(async () => {});
    expect(screen.getByTestId('location-sheet-fallback')).toHaveAccessibleName('Whitby');

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(screen.queryByTestId('location-sheet-fallback')).toBeNull();
    expect(mapShown()).toBe(true);
  });

  it.each([
    ['Escape', async () => { fireEvent.keyDown(document.body, { key: 'Escape' }); }],
    ['Back', async (browser) => { await browser.back(); }],
  ])('⚠️ Ask on a tablet: %s drops the stand-in, keeps the map, frees the app and refocuses the trigger', async (_label, cancel) => {
    const browser = installBackBrowser();
    renderAskShell({ width: 800, ctx: matrixCtx(), props: { mapPane: MAP_PANE } });
    await screen.findByTestId('wf-heat-strip');
    openMapView();
    const trigger = await within(screen.getByTestId('map-screen')).findByTestId('ask-field');
    const appContainer = screen.getByTestId('window-first-shell').closest('body > *');
    trigger.focus();
    fireEvent.click(trigger);
    await act(async () => {});
    await browser.settle();
    expect(screen.getByTestId('ask-sheet-fallback').parentElement).toBe(document.body);
    expect(appContainer).toHaveAttribute('inert');
    // jsdom has no `inert`: a browser drops focus from the trigger to <body> here.
    act(() => { trigger.blur(); });

    await act(async () => { await cancel(browser); });

    expect(screen.queryByTestId('ask-sheet-fallback')).toBeNull();
    expect(mapShown()).toBe(true);
    expect(appContainer).not.toHaveAttribute('inert');
    expect(document.activeElement).toBe(trigger);
  });
});
