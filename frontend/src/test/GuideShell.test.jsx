import { openMapView, pressMenuRow, registerMapDoor } from './shellMapDoor.js';
import React, { useCallback, useRef, useState } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen, waitFor,
} from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import { AskProvider } from '../context/AskContext.jsx';
import { GuideProvider } from '../context/GuideContext.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { GUIDE_ORIGIN } from '../utils/guide.js';
import { installViewport, resetViewport } from './askViewport.js';
import { useAskPlaceSlot } from '../context/AskPlaceSlotContext.jsx';
import {
  MAP_PANE, OPERATIONS_PANE, matrixCtx, shellCtx,
} from './askShellHarness.jsx';
import {
  NOW, readyResponse, settings,
} from './askFixtures.js';

/**
 * The guide as the Plan shell wires it (docs/engineering/user-guide-plan.md, G2): the masthead `?` on
 * desktop and tablet, the ⋯ menu's Guide row on a phone, the docked column taking the Ask dock's slot
 * (mutually exclusive both ways, restore without autofocus), the stacked protocol on the shell's own
 * dialogs, the Ask dock and sheet `?`, and the tab-change behaviour.
 *
 * <p>jsdom has no layout and no {@code inert}; what is asserted is the structure the shell builds and
 * the behaviour it has. The z-index, the docked layout and the frame itself are a browser check.
 */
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

// The first test to open a lazy chunk pays for fetching it.
vi.setConfig({ testTimeout: 30000 });

/** Mounts the shell the way App does: Ask provider, guide provider, the shell registering its closer. */
function Rig({ shellProps }) {
  const [tab, setTab] = useState('plan');
  const closer = useRef(null);
  const register = useCallback((fn) => { closer.current = fn; }, []);
  const closeShellDialogs = useCallback(() => closer.current?.(), []);
  return (
    <AskProvider>
      <GuideProvider closeShellDialogs={closeShellDialogs} activeScreen={tab}>
        <WindowFirstShell registerOpenMap={registerMapDoor}
          onOpenSettings={vi.fn()}
          onSignOut={vi.fn()}
          onShowOnMap={vi.fn()}
          locations={[]}
          onScreenChange={setTab}
          registerCloseDialogs={register}
          {...shellProps}
        />
      </GuideProvider>
    </AskProvider>
  );
}

function mount({ width = 1280, ctx = {}, props = {} } = {}) {
  const viewport = installViewport(width);
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(shellCtx(ctx));
  getAskSettings.mockResolvedValue(settings());
  const view = render(<Rig shellProps={props} />);
  return { ...view, viewport, rerenderShell: (next) => view.rerender(<Rig shellProps={{ ...props, ...next }} />) };
}

const menuButton = () => screen.getByTestId('masthead-menu-button');
/** The guide's one door: the ☰ menu's Guide row (the masthead's old `?` is gone). */
const openGuide = () => pressMenuRow('masthead-menu-guide');
const guideRow = () => {
  if (!screen.queryByTestId('masthead-menu')) fireEvent.click(menuButton());
  return screen.queryByTestId('masthead-menu-guide');
};
const guideDock = () => screen.queryByTestId('guide-dock');
const askDock = () => screen.queryByTestId('ask-dock');
const frameSrc = () => screen.getByTestId('guide-frame').getAttribute('src');
const modalCount = () => document.querySelectorAll('[aria-modal="true"]').length;
const page = (name) => `${GUIDE_ORIGIN}/guide/${name}.html?embed=1`;

// The lazy chunks (the dock, the popup) are fetched on first use; the first test to open one pays for it.
const SLOW = { timeout: 15000 };

async function openAskDock() {
  fireEvent.click(await screen.findByTestId('ask-field', {}, SLOW));
  return screen.findByTestId('ask-dock', {}, SLOW);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  vi.resetAllMocks();
  getReady.mockResolvedValue(readyResponse());
  getAskSettings.mockResolvedValue(settings());
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetViewport();
});

describe('the guide\'s door on desktop and tablet is the ☰ menu\'s Guide row', () => {
  it('on This week it opens that screen\'s page in the docked column', async () => {
    mount({ props: { mapPane: MAP_PANE } });
    await screen.findByTestId('ask-field');
    expect(guideRow()).toHaveTextContent('Guide');
    openGuide();
    expect(frameSrc()).toBe(page('planning'));
    expect(guideDock()).toHaveAttribute('data-guide-surface');
    expect(guideDock().tagName).toBe('ASIDE');
    expect(modalCount()).toBe(0);
  });

  it('follows the reader onto the map view: opened on the screen, it loads the map page when the view opens', async () => {
    mount({ props: { mapPane: MAP_PANE } });
    await screen.findByTestId('ask-field');
    openGuide();
    expect(frameSrc()).toBe(page('planning'));
    openMapView();
    await waitFor(() => expect(frameSrc()).toBe(page('map')));
  });

  it('is a toggle: a second press of the Guide row closes the docked column', async () => {
    mount();
    await screen.findByTestId('ask-field');
    openGuide();
    expect(guideDock()).not.toBeNull();
    openGuide();
    expect(guideDock()).toBeNull();
  });

  it('is absent on Operations, and entering it closes the docked guide', async () => {
    const { rerenderShell } = mount({ props: { operationsPane: OPERATIONS_PANE } });
    await screen.findByTestId('ask-field');
    openGuide();
    expect(guideDock()).not.toBeNull();
    rerenderShell({ operationsOpen: true });
    expect(guideDock()).toBeNull();
    // The menu holds no Guide row while Operations is up (it has no guide page).
    expect(guideRow()).toBeNull();
  });

  it('turns the shell root into the docked row, as the Ask dock does', async () => {
    mount();
    await screen.findByTestId('ask-field');
    expect(screen.getByTestId('window-first-shell')).not.toHaveClass('wf-shell--docked');
    openGuide();
    expect(screen.getByTestId('window-first-shell')).toHaveClass('wf-shell--docked');
    expect(guideDock().parentElement).toBe(screen.getByTestId('window-first-shell'));
    expect(guideDock()).toHaveAttribute('data-band', 'wide');
    openGuide();
    expect(screen.getByTestId('window-first-shell')).not.toHaveClass('wf-shell--docked');
  });

  it('follows the reader onto the map view when it is showing the screen\'s page', async () => {
    mount({ props: { mapPane: MAP_PANE } });
    await screen.findByTestId('ask-field');
    openGuide();
    expect(frameSrc()).toBe(page('planning'));
    // Coming up is a door onto Further ahead, the bottom of the same screen (O2): the page does not move.
    fireEvent.click(screen.getByTestId('further-ahead-jump'));
    await act(async () => { await Promise.resolve(); });
    expect(frameSrc()).toBe(page('planning'));
    openMapView();
    await waitFor(() => expect(frameSrc()).toBe(page('map')));
  });

  it('at tablet width opens the sheet, not the column, and names no controlled element', async () => {
    mount({ width: 800 });
    await screen.findByTestId('ask-field');
    openGuide();
    expect(guideDock()).toBeNull();
    expect(screen.getByRole('dialog', { name: 'PhotoCast guide' })).toBe(screen.getByTestId('bottom-sheet'));
  });
});

describe('review round 1', () => {
  it('a docked guide following the reader to another tab reloads the frame WITHOUT taking focus (arrow keys keep working)', async () => {
    mount({ props: { mapPane: MAP_PANE } });
    await screen.findByTestId('ask-field');
    openGuide();
    expect(screen.getByTestId('guide-close')).toHaveFocus();
    const plan = screen.getByTestId('this-week-heading');
    plan.focus();
    fireEvent.keyDown(plan, { key: 'ArrowRight' });
    // Arrows skip the Coming up door: the guide stays on the screen's page and focus stays on the tab.
    await act(async () => { await Promise.resolve(); });
    expect(plan).toHaveFocus();
    expect(frameSrc()).toBe(page('planning'));
    expect(screen.getByTestId('guide-close')).not.toHaveFocus();
    // The Map is a view now: opening it moves the docked guide to the map page, and focus is the view's title.
    openMapView();
    await waitFor(() => expect(frameSrc()).toBe(page('map')));
    expect(screen.getByTestId('map-screen-title')).toHaveFocus();
  });

  it('a click that left focus on <body> (Safari) still returns focus to the ☰ button on close', async () => {
    mount();
    await screen.findByTestId('ask-field');
    document.activeElement?.blur();
    openGuide();
    expect(guideDock()).not.toBeNull();
    fireEvent.click(screen.getByTestId('guide-close'));
    expect(menuButton()).toHaveFocus();
  });

  it('the phone menu\'s Guide row returns focus to the ⋯ trigger', async () => {
    mount({ width: 390 });
    await screen.findByTestId('ask-bar');
    fireEvent.click(screen.getByTestId('masthead-menu-button'));
    fireEvent.click(screen.getByTestId('masthead-menu-guide'));
    document.activeElement?.blur();
    fireEvent.click(screen.getByTestId('bottom-sheet-close'));
    await waitFor(() => expect(screen.getByTestId('masthead-menu-button')).toHaveFocus());
  });

});

describe('the phone', () => {
  it('the ☰ menu carries a Guide row that closes the menu and opens the sheet', async () => {
    mount({ width: 390 });
    await screen.findByTestId('ask-bar');
    fireEvent.click(screen.getByTestId('masthead-menu-button'));
    fireEvent.click(screen.getByTestId('masthead-menu-guide'));
    expect(screen.queryByTestId('masthead-menu')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'PhotoCast guide' })).toBe(screen.getByTestId('bottom-sheet'));
    expect(frameSrc()).toBe(page('planning'));
  });

  it('the Guide row follows the screen, and is absent on Operations', async () => {
    const { rerenderShell } = mount({ width: 390, props: { mapPane: MAP_PANE, operationsPane: OPERATIONS_PANE } });
    await screen.findByTestId('ask-bar');
    openMapView();
    fireEvent.click(screen.getByTestId('masthead-menu-button'));
    fireEvent.click(screen.getByTestId('masthead-menu-guide'));
    expect(frameSrc()).toBe(page('map'));
    fireEvent.click(screen.getByTestId('bottom-sheet-close'));
    fireEvent.click(screen.getByTestId('map-screen-close'));
    rerenderShell({ operationsOpen: true });
    expect(guideRow()).toBeNull();
  });

  it('leaves the existing rows in order, with Guide before Sign out', async () => {
    mount({ width: 390 });
    await screen.findByTestId('ask-bar');
    fireEvent.click(screen.getByTestId('masthead-menu-button'));
    const rows = Array.from(screen.getByTestId('masthead-menu').querySelectorAll('.wf-mast-menu-row'))
      .map((row) => row.textContent);
    expect(rows).toEqual(['Settings', 'Change home postcode', 'Guide', 'Sign out']);
  });
});

describe('the docked guide and the Ask dock share one slot', () => {
  it('opening the guide hides an open dock, and closing the guide brings it back', async () => {
    mount();
    await openAskDock();
    openGuide();
    expect(askDock()).toBeNull();
    expect(guideDock()).not.toBeNull();
    fireEvent.click(screen.getByTestId('guide-close'));
    expect(guideDock()).toBeNull();
    expect(askDock()).not.toBeNull();
  });

  it('restores the dock WITHOUT stealing focus from the door that opened the guide', async () => {
    mount();
    await openAskDock();
    menuButton().focus();
    openGuide();
    fireEvent.click(screen.getByTestId('guide-close'));
    expect(askDock()).not.toBeNull();
    expect(menuButton()).toHaveFocus();
    expect(screen.getByTestId('ask-input')).not.toHaveFocus();
  });

  it('a dock that was not open stays closed when the guide closes', async () => {
    mount();
    await screen.findByTestId('ask-field');
    openGuide();
    fireEvent.click(screen.getByTestId('guide-close'));
    expect(askDock()).toBeNull();
  });

  it('opening the dock closes the guide, and focus goes to the dock\'s field', async () => {
    mount();
    await screen.findByTestId('ask-field');
    openGuide();
    expect(guideDock()).not.toBeNull();
    fireEvent.click(screen.getByTestId('ask-field'));
    expect(guideDock()).toBeNull();
    expect(await screen.findByTestId('ask-dock')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('ask-input')).toHaveFocus());
  });

  it('the dock\'s own `?` swaps it for the guide; closing the guide then focuses the restored dock\'s field', async () => {
    mount();
    await openAskDock();
    fireEvent.click(screen.getByTestId('ask-dock-guide'));
    expect(askDock()).toBeNull();
    expect(frameSrc()).toBe(page('ask-photocast'));
    fireEvent.click(screen.getByTestId('guide-close'));
    expect(askDock()).not.toBeNull();
    // The door lived in the dock and went with it, so there is nothing to return to: the field it is.
    await waitFor(() => expect(screen.getByTestId('ask-input')).toHaveFocus());
  });

  it('a dock reopened later by the reader focuses its field as ever (the quiet restore is one-shot)', async () => {
    mount();
    await openAskDock();
    menuButton().focus();
    openGuide();
    fireEvent.click(screen.getByTestId('guide-close'));
    fireEvent.click(screen.getByTestId('ask-dock-close'));
    expect(askDock()).toBeNull();
    fireEvent.click(screen.getByTestId('ask-field'));
    await screen.findByTestId('ask-dock');
    await waitFor(() => expect(screen.getByTestId('ask-input')).toHaveFocus());
  });

  it('the guide is inert, never the page, under a shell dialog', async () => {
    const { rerenderShell } = mount();
    await screen.findByTestId('ask-field');
    openGuide();
    expect(guideDock()).not.toHaveAttribute('inert');
    rerenderShell({ settingsOpen: true });
    expect(guideDock()).toHaveAttribute('inert');
  });
});

describe('stacked over the shell\'s own dialogs', () => {
  /** Mounts the shell and opens a place's four-day sheet by the Map callout's handoff. */
  const mountWithSheet = async () => {
    const { rerenderShell } = mount({ ctx: matrixCtx() });
    rerenderShell({
      locationSheetHandoff: {
        id: 123, name: 'Whitby', regionName: 'North York Moors & Coast', nonce: 1,
      },
    });
    return screen.findByTestId('location-sheet', {}, SLOW);
  };

  it('over the four-day location sheet it is a dialog, and the sheet is told it is stacked: inert, no aria-modal', async () => {
    const sheet = await mountWithSheet();
    expect(sheet).toHaveAttribute('aria-modal', 'true');
    openGuide();
    expect(screen.getByTestId('guide-dialog')).toHaveAttribute('aria-modal', 'true');
    expect(sheet).not.toHaveAttribute('aria-modal');
    expect(sheet).toHaveAttribute('inert');
    expect(modalCount()).toBe(1);
    expect(guideDock()).toBeNull();
  });

  it('Escape closes only the guide; the sheet answers the next one', async () => {
    await mountWithSheet();
    openGuide();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('guide-dialog')).toBeNull();
    expect(screen.getByTestId('location-sheet')).toBeInTheDocument();
    expect(screen.getByTestId('location-sheet')).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('location-sheet')).not.toHaveAttribute('inert');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('location-sheet')).toBeNull());
  });

  it('over search it is a dialog, and search is stacked and withholds its Escape', async () => {
    mount({ ctx: matrixCtx() });
    await screen.findByTestId('wf-heat-strip');
    fireEvent.click(screen.getByTestId('window-first-search'));
    const search = await screen.findByTestId('plan-search', {}, SLOW);
    openGuide();
    expect(screen.getByTestId('guide-dialog')).toBeInTheDocument();
    expect(search).toHaveAttribute('inert');
    expect(search).not.toHaveAttribute('aria-modal');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('guide-dialog')).toBeNull();
    expect(screen.getByTestId('plan-search')).toBeInTheDocument();
  });

});

describe('the Ask surfaces\' own `?`', () => {
  it('the dock header carries one before the ✕, and it opens the Ask page', async () => {
    mount();
    await openAskDock();
    const help = screen.getByTestId('ask-dock-guide');
    expect(help).toHaveAccessibleName('Guide for Ask PhotoCast');
    expect(help.nextElementSibling).toBe(screen.getByTestId('ask-dock-close'));
    fireEvent.click(help);
    expect(frameSrc()).toBe(page('ask-photocast'));
  });

  it('the tablet\'s Ask sheet carries one, which opens the guide as a second sheet; Escape closes only the guide', async () => {
    mount({ width: 800 });
    fireEvent.click(await screen.findByTestId('ask-field'));
    const askSheet = await screen.findByRole('dialog', { name: 'Ask PhotoCast' });
    fireEvent.click(screen.getByTestId('ask-sheet-guide'));
    expect(screen.getByRole('dialog', { name: 'PhotoCast guide' })).toBeInTheDocument();
    expect(frameSrc()).toBe(page('ask-photocast'));
    // The guide sheet is the later one in the document, so BottomSheet's last-dialog rule answers for it.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'PhotoCast guide' })).toBeNull();
    expect(askSheet.isConnected).toBe(true);
  });

  it('is on the phone sheet too', async () => {
    mount({ width: 390 });
    fireEvent.click(await screen.findByTestId('ask-bar'));
    await screen.findByRole('dialog', { name: 'Ask PhotoCast' });
    expect(screen.getByTestId('ask-sheet-guide')).toHaveAccessibleName('Guide for Ask PhotoCast');
  });
});

/** Stands where the Map stands: shows what the dock offers it through the shell's context. */
function SlotProbe() {
  const slot = useAskPlaceSlot();
  return <div data-testid="slot-probe">{`${slot?.dockShown ? 'shown' : 'hidden'}:${slot?.band}`}</div>;
}

describe('what the dock offers the map while the guide holds, or does not hold, its column', () => {
  const probe = () => screen.getByTestId('slot-probe').textContent;

  it.each([
    [1280, 'wide'],
    [1100, 'desktop'],
  ])('at %ipx offers a dock that is on screen, in the %s band, and withdraws it under the docked guide', async (width, band) => {
    mount({ width, props: { mapPane: <SlotProbe /> } });
    await screen.findByTestId('ask-field');
    openMapView();
    expect(probe()).toBe(`hidden:${band}`);
    await openAskDock();
    expect(probe()).toBe(`shown:${band}`);

    openGuide();
    expect(guideDock()).not.toBeNull();
    expect(probe()).toBe(`hidden:${band}`);
  });

  it('keeps the dock in its column when the guide opens as a dialog over search', async () => {
    mount({ ctx: matrixCtx() });
    await screen.findByTestId('wf-heat-strip');
    await openAskDock();
    fireEvent.click(screen.getByTestId('window-first-search'));
    await screen.findByTestId('plan-search', {}, SLOW);

    openGuide();

    expect(screen.getByTestId('guide-dialog')).toBeInTheDocument();
    expect(askDock()).not.toBeNull();
  });
});
