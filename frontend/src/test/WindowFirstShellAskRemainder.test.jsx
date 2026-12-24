/**
 * What the existing suites left unpinned of the Ask wiring, the map's List door and the area sheet's focus flag before
 * it moved into hooks (shell-app-split-plan.md F5).
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { resetViewport } from './askViewport.js';
import {
  MAP_PANE, matrixCtx, OPERATIONS_PANE, renderAskShell,
} from './askShellHarness.jsx';
import {
  NOW, ownResponse, readyResponse, SALTBURN, settings, WHITBY,
} from './askFixtures.js';
import * as guideContext from '../context/GuideContext.jsx';
import {
  openArea, press, seen,
} from './shellLayerHarness.jsx';

const sheet = vi.hoisted(() => ({ area: null }));

vi.mock('../api/almanacApi.js', async () => (await import('./shellLayerHarness.jsx')).almanacMock());
vi.mock('../api/askApi.js', async (importOriginal) => (await import('./shellLayerHarness.jsx')).askApiMock(importOriginal));
vi.mock('../components/PlanSearch.jsx', async () => (await import('./shellLayerHarness.jsx')).planSearchMock());
vi.mock('../components/AreaSheet.jsx', () => ({
  default: (props) => { sheet.area = props; return <div role="dialog" data-testid="area-stub" />; },
}));
vi.mock('../components/YourPlacesRow.jsx', () => ({
  default: ({ onOpenArea }) => (
    <button type="button" data-testid="area-chip" onClick={(e) => onOpenArea({ id: 8, name: 'North', locationIds: [42] }, e.currentTarget)}>chip</button>
  ),
}));
vi.mock('../hooks/useAreaFind.js', async (importOriginal) => (
  (await import('./shellLayerHarness.jsx')).areaFindMock(importOriginal)));
import { ask, getAskSettings, getReady } from '../api/askApi.js';

const ROSTER = [
  { id: WHITBY, name: 'Whitby', lat: 54.49, lon: -0.61 },
  { id: SALTBURN, name: 'Saltburn', lat: 54.58, lon: -0.97 },
];
const mapProps = () => ({ mapPane: MAP_PANE, locations: ROSTER, onOpenMapTab: vi.fn() });

/** The dock at 1280px, holding an answer whose first pick is planned. */
async function planInDock(props = {}, ctx = {}) {
  const view = renderAskShell({ width: 1280, ctx: { ...matrixCtx(), ...ctx }, props: { ...mapProps(), ...props } });
  await press(await screen.findByTestId('ask-field'));
  ask.mockResolvedValue(ownResponse());
  await userEvent.type(await screen.findByTestId('ask-input'), 'Where is good?{Enter}');
  await screen.findByTestId('ask-picks');
  await press(screen.getByTestId('ask-plan-this-1'));
  return view;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.resetAllMocks();
  getReady.mockResolvedValue(readyResponse());
  getAskSettings.mockResolvedValue(settings());
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetViewport();
  seen.find = null;
  sheet.area = null;
});

describe('the area sheet\'s focus flag', () => {
  it('sends focus to Find after a Find pick, and leaves it to the sheet once that one has closed', async () => {
    renderAskShell({ width: 1280, ctx: matrixCtx() });
    const findButton = screen.getByTestId('window-first-search');

    await openArea();
    await vi.waitFor(() => expect(sheet.area).not.toBeNull());
    expect(sheet.area.restoreFocusFallback()).toBe(findButton);

    await act(async () => { sheet.area.onClose(); });
    await press(screen.getByTestId('area-chip'));

    expect(sheet.area.restoreFocusFallback()).toBeNull();
  });
});

describe('a planned pick', () => {
  it('lets go of its card while Operations is open, and marks it again on the way back', async () => {
    const view = await planInDock({}, { scoreRows: [] });
    const marked = () => document.querySelectorAll('[data-ask-highlight="true"]').length;
    await vi.waitFor(() => expect(marked()).toBe(1));

    await act(async () => { view.rerenderShell({ operationsOpen: true, operationsPane: OPERATIONS_PANE }); });
    expect(marked()).toBe(0);
    await act(async () => { view.rerenderShell({}); });

    expect(marked()).toBe(1);
  });

  it('"Show on map" puts the pick\'s own place in the view\'s address', async () => {
    await planInDock();

    await press(screen.getByTestId('ask-plan-open'));

    await vi.waitFor(() => expect(window.location.hash).toMatch(new RegExp(`/(${WHITBY}|${SALTBURN})$`)));
  });

  it('sends the postcode nudge to the postcode route when there is one, not to plain settings', async () => {
    const onSetPostcode = vi.fn();
    const view = await planInDock({ onSetPostcode }, { reachById: new Map(), homePlace: null });

    await press(screen.getByTestId('ask-plan-postcode'));

    expect(onSetPostcode).toHaveBeenCalledWith(expect.any(Function));
    expect(view.props.onOpenSettings).not.toHaveBeenCalled();
    // The return address skips the Ask field while settings stands and the field cannot take focus.
    await act(async () => { view.rerenderShell({ settingsOpen: true, onSetPostcode }); });
    expect(screen.getByTestId('ask-field')).toBeDisabled();
    expect(onSetPostcode.mock.calls[0][0]()).toBe(screen.getByTestId('this-week-heading'));
  });
});

describe('the dock', () => {
  it('ends a docked guide when the field asks for the dock', async () => {
    const closeGuide = vi.fn();
    vi.spyOn(guideContext, 'useGuide').mockReturnValue({
      open: true,
      presentation: 'docked',
      page: 'plan',
      hash: '',
      nonce: 0,
      focusKey: 0,
      tracked: null,
      guideModal: false,
      lastClose: { seq: 0, restoreFocus: true, doorInDock: false },
      openGuide: vi.fn(),
      closeGuide,
      trackGuide: vi.fn(),
    });
    renderAskShell({ width: 1280, ctx: matrixCtx() });

    await press(await screen.findByTestId('ask-field'));

    expect(closeGuide).toHaveBeenCalledWith({ restoreFocus: false });
  });
});
