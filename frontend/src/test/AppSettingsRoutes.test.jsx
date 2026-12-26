import './appApiMocks.js';
import './appSettingsMocks.jsx';
import { menuRow, openMapWhenOffered } from './shellMapDoor.js';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  act, render, screen, fireEvent, within, waitFor,
} from '@testing-library/react';
import App from '../App.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { ukDateStrOffset } from '../utils/mapDates.js';
import {
  DERWENTWATER, holdIdle, noHomeSettings, oneWindowContext, releaseIdle, seedAuth, solarRows, stubAppData,
} from './appFixtures.js';
import { getAuroraStatus } from '../api/auroraApi.js';
import { deleteAccount } from '../api/accountApi.js';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { __resetForTests } from '../utils/dialogHistory.js';

/**
 * Every route into the settings dialog takes down the dialog it would otherwise open over.
 *
 * <p>`UserSettingsModal` is a SIBLING of the Plan shell in `App`, so it is outside every mechanism
 * the shell has for ordering its own layers: it is not a `Modal` the shell renders, the shell's
 * `stackedOverLayer` cannot see it, and it takes no `stacked` opt-in. It cannot be ordered against a
 * shell dialog — it can only be arrived at with none of them open. "At most one dialog may claim to
 * be the modal" is held route by route (v1-retirement §4.3), and M5 closed the cog's. This file
 * holds the other two routes into the same dialog, through the real
 * `App`, so the count is taken against the real settings dialog rather than against a handler that
 * was merely called:
 *
 * <ul>
 *   <li>the masthead tick line's "set a postcode" nudge, which `App` wires straight to its own
 *       handler — reachable by Tab from an open search, because the dialog is not a trap and
 *       the tick line keeps its tab stops while only the dialog is up;</li>
 *   <li>the Map tab's ⌂ in its no-postcode state, which reaches `App` through the map pane rather
 *       than through the shell at all — reachable by Tab from search the callout's
 *       the Find button opens OVER the map (map-tab-v2-plan.md O-18; the Tab-out itself is O-20
 *       arm A).</li>
 * </ul>
 *
 * <p>⚠️ <b>Not "the only modal on the page", and the file does not claim it.</b> An Operations-tab
 * admin `Modal` is left open under settings on purpose — it can hold data a close would lose — and
 * a dialog opened behind settings after it opened (the reverse route) is not answered by any of
 * this. Both are named in the changelog entry.
 *
 * <p>⚠️ <b>In `App`, the cog's and the nudge's routes are covered twice</b> — by the shell's own
 * close on the press and by the `settingsOpen` edge — so no test here can tell which one held.
 * `WindowFirstShellSheet.test.jsx` renders the shell without `App` and pins each. The ⌂'s route has
 * only the edge, which is why its second opening is tested here.
 *
 * <p>The count is filtered off the dialog ROLE rather than a raw `[aria-modal]` selector, as
 * `WindowFirstShellSheet.test.jsx`'s own count is: it fails naming which dialogs are on screen.
 *
 * <p>Mocked at the API-module boundary as `App.test.jsx` is; the shell's context is stubbed the way
 * every shell suite stubs it (the derivations have their own files), so the matrix has a window to
 * open. The Map pane is a stub carrying the two controls this file needs from it — the real ⌂'s
 * own rule (it calls `onOpenSettings` only while there is no home and no origin) is
 * `MapViewCentreOnHome.test.jsx`'s to pin; what is App's, and this file's, is where that call goes.
 */

vi.mock('../components/WindowFirstShell.jsx', async (importOriginal) => (
  (await import('./shellMapDoor.js')).withMapDoors(await importOriginal())
));

const TOMORROW = ukDateStrOffset(1);

/** A live alert the banner shows, so its Map door can be pressed. */
const AURORA_ALERT = {
  level: 'MODERATE', kpIndex: 6, active: true, currentNightDate: TOMORROW, simulated: false,
};

const NUDGE = 'Set a postcode to see sunrise and sunset';
const HOME_CONTROL = 'Set your home postcode in Settings';
/** The postcode field's accessible name — the settings dialog's "Home location" heading. */
const POSTCODE_FIELD = 'Home location';

// ── Harness ──────────────────────────────────────────────────────────────────

const renderApp = () => {
  seedAuth('PRO_USER');
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(oneWindowContext());
  render(<App />);
};

/** The dialogs claiming to be THE modal — the property this file exists for is that there is one. */
const modals = () => screen.queryAllByRole('dialog')
  .filter((dialog) => dialog.getAttribute('aria-modal') === 'true');

/**
 * Presses a control the way a keyboard reader does — focus first, then the activation — so each
 * dialog's own focus bookkeeping records the element that was really pressed. A bare
 * `fireEvent.click` moves no focus in jsdom, and every dialog would record `<body>` as its opener.
 */
async function press(control) {
  act(() => { control.focus(); });
  await act(async () => { fireEvent.click(control); });
}

/** Opens search, the dialog the shell owns, from the Find button (the one way a reader reaches it from the page). */
async function openSearch() {
  await screen.findByTestId('wf-heat-strip');
  await press(screen.getByTestId('window-first-search'));
  const input = await screen.findByTestId('plan-search-input');
  await waitFor(() => expect(input).toHaveFocus());
  return input;
}

/** Opens the map view — the pane mounts on first open — and waits for the stub pane. */
async function openMapTab() {
  await openMapWhenOffered();
  return screen.findByTestId('map-pane-stub');
}

/** Opens search OVER the map view. */
async function openSearchOverMap() {
  await press(screen.getByTestId('window-first-search'));
  const input = await screen.findByTestId('plan-search-input');
  await waitFor(() => expect(input).toHaveFocus());
  return input;
}

/** Closes the settings dialog from its own ×, and lets a frame pass so nothing is still pending. */
async function closeSettings(dialog) {
  await press(within(dialog).getByRole('button', { name: 'Close Settings' }));
  await act(async () => {
    await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
  });
  expect(screen.queryByTestId('settings-modal')).toBeNull();
}

/**
 * Waits for the settings dialog's own read, so nothing is still landing when a test asserts — and
 * for its mount frame, so a later focus assertion cannot be answered by it.
 *
 * <p>⚠️ And checks the Plan did not crash behind it. `PlanErrorBoundary` wraps the shell while the
 * settings dialog is its sibling, so a shell that threw on the press — a render-phase loop in the
 * close, say — still leaves "one modal, named Settings, and the Plan dialog gone": every count in
 * this file would pass against a dead Plan.
 */
async function settingsSettled() {
  const dialog = await screen.findByTestId('settings-modal');
  expect(screen.queryByTestId('plan-error')).toBeNull();
  await within(dialog).findByRole('textbox', { name: POSTCODE_FIELD });
  await act(async () => {
    await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
  });
  return dialog;
}

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '';
  // TOMORROW, by `App`'s own helper, so no assertion depends on the time of day the suite runs.
  stubAppData({
    forecasts: solarRows(DERWENTWATER, [ukDateStrOffset(1)]),
    locations: DERWENTWATER,
    settings: noHomeSettings('PRO_USER'),
  });
  holdIdle();
});

afterEach(() => {
  vi.restoreAllMocks();
  releaseIdle();
});

// ── The routes ───────────────────────────────────────────────────────────────

describe('App — every route into settings takes down the dialog it would open over', () => {
  describe('the masthead cog and postcode nudge, on the Plan tab', () => {
    it('the cog over search — the control case: the harness reads the real settings dialog as the one modal', async () => {
      // Proves the harness first: the real settings dialog counts as a modal here, and the route M5
      // closed leaves it alone. Every negative below rests on this reading right.
      renderApp();
      await openSearch();

      await press(menuRow('window-first-settings'));
      await settingsSettled();

      expect(modals()).toHaveLength(1);
      expect(modals()[0]).toHaveAccessibleName('Settings');
      expect(screen.queryByTestId('plan-search')).toBeNull();
    });

    it('⚠️ the nudge over search: search is gone in the render settings opens in', async () => {
      // Before the fix: the search dialog AND settings, both `aria-modal="true"`, neither inert — and the
      // search dialog's own Escape listener still armed underneath, so one press closed the dialog the
      // reader could not see while the one they were in stayed up (M5's measurement of the cog).
      renderApp();
      await openSearch();

      await press(screen.getByRole('button', { name: NUDGE }));
      await settingsSettled();

      expect(modals()).toHaveLength(1);
      expect(modals()[0]).toHaveAccessibleName('Settings');
      expect(screen.queryByTestId('plan-search')).toBeNull();
    });

    it('the nudge over search still opens settings on the postcode field', async () => {
      // The nudge's whole reason for being a different handler from the cog. Closing the search dialog
      // first must not cost it: the dialog opens on the field the nudge names.
      renderApp();
      await openSearch();

      await press(screen.getByRole('button', { name: NUDGE }));
      const dialog = await settingsSettled();

      await waitFor(() => expect(within(dialog).getByRole('textbox', { name: POSTCODE_FIELD })).toHaveFocus());
    });

    it('Escape closes Settings opened from the cog and hands focus back to the cog, as the × does', async () => {
      renderApp();
      await screen.findByTestId('wf-heat-strip');
      const cog = screen.getByTestId('masthead-menu-button');
      await press(menuRow('window-first-settings'));
      await settingsSettled();

      await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }); });
      await act(async () => {
        await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
      });

      expect(screen.queryByTestId('settings-modal')).toBeNull();
      expect(cog).toHaveFocus();
    });

    // The window search dialog's two landings (G2b dropped them with the search dialog) have a live equivalent in search a
    // Find pick opens: the dialog and settings change places in one commit, the dialog's `useDialogFocus` cleanup counts
    // focus as stranded and restores it to the dialog's own opener (the Find button, through `restoreFocusFallback`),
    // and settings then records THAT as its own. jsdom pins of the ORDER, as the dropped tests were.
    it('the nudge over search: closing settings lands on the Find button search was opened from', async () => {
      renderApp();
      await openSearch();
      const find = screen.getByTestId('window-first-search');

      await press(screen.getByRole('button', { name: NUDGE }));
      await closeSettings(await settingsSettled());

      expect(find).toHaveFocus();
    });

    it('the nudge over search: with that opener unable to take focus, it lands on the nudge', async () => {
      renderApp();
      await openSearch();
      const find = screen.getByTestId('window-first-search');
      const nudge = screen.getByRole('button', { name: NUDGE });

      await press(nudge);
      const dialog = await settingsSettled();
      // `disabled` stands in for the opener having gone: `useDialogFocus` treats an opener that refuses focus as lost.
      act(() => { find.disabled = true; });
      await closeSettings(dialog);

      expect(nudge, 'the nudge\'s fallback: the origin slot it stands in').toHaveFocus();
    });

    it('the nudge with nothing open: closing settings returns to the nudge itself', async () => {
      // The control for the two cases above: no dialog of the shell's closes, so nothing moves focus
      // before the settings dialog records its opener, and the opener is the control pressed.
      renderApp();
      await screen.findByTestId('wf-heat-strip');
      const nudge = screen.getByRole('button', { name: NUDGE });

      await press(nudge);
      await closeSettings(await settingsSettled());

      expect(nudge).toHaveFocus();
    });
  });

  describe('the map ⌂, on the Map tab', () => {
    it('with nothing over the map — the control case', async () => {
      renderApp();
      await openMapTab();

      await press(screen.getByRole('button', { name: HOME_CONTROL }));
      await settingsSettled();

      expect(modals()).toHaveLength(1);
      expect(modals()[0]).toHaveAccessibleName('Settings');
    });

    it('opens settings on the postcode field — the one control the ⌂ exists to land a reader on', async () => {
      // The nudge's landing is pinned above; the ⌂ reaches `App` by its own handler, through the
      // map pane, and nothing pinned where that one lands.
      renderApp();
      await openMapTab();

      await press(screen.getByRole('button', { name: HOME_CONTROL }));
      const dialog = await settingsSettled();

      await waitFor(() => expect(within(dialog).getByRole('textbox', { name: POSTCODE_FIELD })).toHaveFocus());
    });

    it('⚠️ over search: search is gone in the render settings opens in', async () => {
      // The route O-18 made: the dialog opens OVER the map with the tab unmoved, and the map under
      // it is a whole interactive pane — so a keyboard reader Tabs out onto the ⌂ (O-20 arm A) and
      // presses it. Before the fix the dialog stayed up under settings, both claiming the modal, and
      // its Escape listener — armed, since nothing is stacked over it in the shell's own count —
      // took the dialog down behind the settings dialog on the next press.
      renderApp();
      await openMapTab();
      await openSearchOverMap();

      await press(screen.getByRole('button', { name: HOME_CONTROL }));
      await settingsSettled();

      expect(modals()).toHaveLength(1);
      expect(modals()[0]).toHaveAccessibleName('Settings');
      expect(screen.queryByTestId('plan-search')).toBeNull();
    });

    it('over search: the tab does not move — the peek\'s own rule, kept', async () => {
      // O-18: search leaves the reader on the map so they can back-track to the selection they
      // opened it from. Settings is not a destination either, so taking the dialog down must not
      // take the map with it — the cog, reached from the same dialog, moves no tab.
      renderApp();
      await openMapTab();
      await openSearchOverMap();

      await press(screen.getByRole('button', { name: HOME_CONTROL }));
      await settingsSettled();

      expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
      expect(screen.getByTestId('map-pane-stub')).toBeVisible();
    });

    it('over search: closing settings lands on the control search was opened from', async () => {
      // Search's own recorded opener, restored by its cleanup in the commit settings opens in.
      renderApp();
      await openMapTab();
      await openSearchOverMap();

      await press(screen.getByRole('button', { name: HOME_CONTROL }));
      await closeSettings(await settingsSettled());

      expect(screen.getByTestId('window-first-search')).toHaveFocus();
    });

    it('the ⚙ cog over search takes it down too, and moves no tab either', async () => {
      // The masthead is on every tab, and the cog is not taken out of the tab order under a dialog,
      // so it is the Map tab's other route into settings over search. It closes through the same
      // `closeShellLayers` naming the tab in force — the map's own rule (O-18) is that nothing here moves
      // the reader off the map.
      renderApp();
      await openMapTab();
      await openSearchOverMap();

      await press(menuRow('window-first-settings'));
      await settingsSettled();

      expect(modals()).toHaveLength(1);
      expect(screen.queryByTestId('plan-search')).toBeNull();
      expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
    });

    it('the postcode nudge on the Map tab opens settings where the reader is, moving no tab', async () => {
      // The nudge renders on every tab while no home is saved. Its close names the tab in force, so
      // pressing it from the map must not carry the reader back to the Plan.
      renderApp();
      await openMapTab();

      await press(screen.getByRole('button', { name: NUDGE }));
      await settingsSettled();

      expect(modals()).toHaveLength(1);
      expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
    });

    it('⚠️ over search a SECOND time: the close re-arms when settings closes', async () => {
      // The ⌂'s route has nothing but the edge, and every other test opens settings once — so an
      // edge that latched on the first opening and never reset passed them all. The route back to
      // this state is the one the test above lands the reader on: closing settings returns them to
      // the Find button, one press from search, and the ⌂ is where they just were.
      renderApp();
      await openMapTab();
      await openSearchOverMap();
      await press(screen.getByRole('button', { name: HOME_CONTROL }));
      await closeSettings(await settingsSettled());

      await openSearchOverMap();
      await press(screen.getByRole('button', { name: HOME_CONTROL }));
      await settingsSettled();

      expect(modals()).toHaveLength(1);
      expect(modals()[0]).toHaveAccessibleName('Settings');
      expect(screen.queryByTestId('plan-search')).toBeNull();
    });
  });

  describe('the aurora banner\'s Map door, through the REAL shell (C4)', () => {
    beforeEach(() => {
      getAuroraStatus.mockResolvedValue(AURORA_ALERT);
    });

    const handoff = () => JSON.parse(screen.getByTestId('stub-handoff').textContent || 'null');

    it('opens no dialog of its own, so settings is the only modal after the cog', async () => {
      renderApp();
      await screen.findByTestId('wf-heat-strip');
      await press(await screen.findByTestId('aurora-banner'));
      expect(modals()).toHaveLength(0);
      expect(screen.queryByRole('dialog', { name: 'Aurora tonight' })).toBeNull();

      await press(menuRow('window-first-settings'));
      await settingsSettled();

      expect(modals()).toHaveLength(1);
      expect(modals()[0]).toHaveAccessibleName('Settings');
    });

    it('over an open search: search is gone, the Map tab is in force and the pane holds the night door', async () => {
      renderApp();
      await openSearch();

      await press(await screen.findByTestId('aurora-banner'));

      await waitFor(() => expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden'));
      expect(screen.queryByTestId('plan-search')).toBeNull();
      expect(modals()).toHaveLength(0);
      await waitFor(() => expect(handoff()).toMatchObject({
        source: 'plan', eventType: 'AURORA', night: { kind: 'aurora', date: TOMORROW },
      }));
    });

    it('focus lands on the map view\'s title on arrival (not <body>)', async () => {
      renderApp();
      await screen.findByTestId('wf-heat-strip');

      await press(await screen.findByTestId('aurora-banner'));

      await waitFor(() => expect(screen.getByTestId('map-screen-title')).toHaveFocus());
    });

    it('⚠️ pressed ON the Map tab with the Map-hosted search open: search closes FIRST, then the window changes in place', async () => {
      renderApp();
      await openMapTab();
      await openSearchOverMap();
      expect(screen.getByTestId('plan-search')).toBeInTheDocument();

      await press(await screen.findByTestId('aurora-banner'));

      await waitFor(() => expect(screen.queryByTestId('plan-search')).toBeNull());
      expect(modals()).toHaveLength(0);
      expect(handoff()).toMatchObject({ source: 'map', night: { kind: 'aurora', date: TOMORROW } });
      // Nothing else moved: still the Map tab, no lens carried.
      expect(screen.getByTestId('map-screen')).not.toHaveAttribute('hidden');
      expect(handoff()).not.toHaveProperty('minRating');
    });
  });
});

// ── Account deletion ─────────────────────────────────────────────────────────

describe('App — deleting the account from the real settings dialog (R5b)', () => {
  it('a 204 signs the reader out through App\'s own logout: the session is cleared and the dialog is gone', async () => {
    // The wiring `UserSettingsModal.test.jsx` cannot see: `App` must hand the dialog its sign-out.
    deleteAccount.mockReset().mockResolvedValue(undefined);
    renderApp();
    await screen.findByTestId('wf-heat-strip');
    await press(menuRow('window-first-settings'));
    const dialog = await settingsSettled();
    expect(localStorage.getItem('goldenhour_token')).toBe('test-token');

    await press(within(dialog).getByTestId('settings-delete-open'));
    fireEvent.change(within(dialog).getByTestId('settings-delete-password'), { target: { value: 'pw-123' } });
    await press(within(dialog).getByTestId('settings-delete-confirm'));

    await waitFor(() => expect(localStorage.getItem('goldenhour_token')).toBeNull());
    expect(deleteAccount).toHaveBeenCalledTimes(1);
    expect(deleteAccount).toHaveBeenCalledWith('pw-123');
    await waitFor(() => expect(screen.queryByTestId('settings-modal')).toBeNull());
    expect(localStorage.getItem('goldenhour_role')).toBeNull();
  });

  it('a refusal leaves the reader signed in with the dialog open', async () => {
    deleteAccount.mockReset().mockRejectedValue({ response: { status: 403, data: { error: 'Password is incorrect' } } });
    renderApp();
    await screen.findByTestId('wf-heat-strip');
    await press(menuRow('window-first-settings'));
    const dialog = await settingsSettled();

    await press(within(dialog).getByTestId('settings-delete-open'));
    fireEvent.change(within(dialog).getByTestId('settings-delete-password'), { target: { value: 'nope' } });
    await press(within(dialog).getByTestId('settings-delete-confirm'));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Password is incorrect');
    expect(localStorage.getItem('goldenhour_token')).toBe('test-token');
    expect(screen.getByTestId('settings-modal')).toBeInTheDocument();
  });
});

describe('App — the Back button and the settings dialog', () => {
  afterEach(() => {
    uninstallBackBrowser();
    window.history.replaceState(null, '');
  });

  it('boots the dialog-history engine at mount: a marker a previous page load left on this entry is stripped', async () => {
    __resetForTests();
    window.history.replaceState({ phLayer: { session: 'an-earlier-page-load', depth: 2 }, keep: 1 }, '');

    renderApp();
    await screen.findByTestId('wf-heat-strip');

    expect(window.history.state?.phLayer).toBeUndefined();
    expect(window.history.state?.keep).toBe(1);
  });

  it('Back closes Settings, and Settings closed with its own × leaves no entry behind', async () => {
    const b = installBackBrowser();
    renderApp();
    await screen.findByTestId('wf-heat-strip');

    await press(menuRow('window-first-settings'));
    await settingsSettled();
    await b.settle();
    expect(b.history.pushState).toHaveBeenCalledTimes(1);
    await b.back();
    await waitFor(() => expect(screen.queryByTestId('settings-modal')).toBeNull());
    expect(b.index).toBe(0);

    await press(menuRow('window-first-settings'));
    const dialog = await settingsSettled();
    await b.settle();
    await closeSettings(dialog);
    await b.settle();
    expect(b.index).toBe(0);
    expect(b.history.state?.phLayer).toBeUndefined();
  });
});
