/**
 * How the shell wires its masthead: the ☰ menu's rows, the light row and the Find buttons. Pinned before the band moves
 * into `shell/ShellMasthead.jsx` (shell-app-split-plan.md W13).
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  render, screen, fireEvent, act,
} from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { warmSettingsModal } from '../utils/settingsModalChunk.js';
import { lensShellCtx } from './shellLensHarness.jsx';

let mockIsMobile = false;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));
vi.mock('../utils/settingsModalChunk.js', () => ({ warmSettingsModal: vi.fn(), loadSettingsModal: vi.fn() }));
const guide = vi.hoisted(() => ({ value: null }));
vi.mock('../context/GuideContext.jsx', async (importOriginal) => {
  const actual = await importOriginal();
  const Real = actual.useGuide;
  return { ...actual, useGuide: () => ({ ...Real(), ...guide.value }) };
});

const TODAY = '2026-08-08';
const LIGHT = {
  label: 'Home', shortLabel: 'Home', civilDawn: '05:32', sunrise: '06:04', sunset: '19:58', civilDusk: '20:31',
};
const LAKES = { id: 3, name: 'The Lake District', baseName: 'Keswick' };

function draw(overrides = {}, extra = {}) {
  let context = { ...lensShellCtx(TODAY), ...overrides };
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockImplementation(() => context);
  const props = {
    onOpenSettings: vi.fn(), onSignOut: vi.fn(), onShowOnMap: vi.fn(), onSetPostcode: vi.fn(), locations: [],
    light: LIGHT, ...extra,
  };
  const view = render(<WindowFirstShell {...props} />);
  return {
    props,
    change: (next, nextProps = {}) => {
      context = { ...context, ...next };
      view.rerender(<WindowFirstShell {...props} {...nextProps} />);
    },
  };
}

const find = () => screen.getByTestId('window-first-search');
const openFind = () => act(async () => { fireEvent.click(find()); });
const menuRow = (testId) => {
  fireEvent.click(screen.getByTestId('masthead-menu-button'));
  return screen.getByTestId(testId);
};
/** A place sheet over the screen, by the Map's handoff: the other thing Find refuses under. */
const openSheet = (view) => act(async () => {
  view.change({}, { locationSheetHandoff: { id: 1, name: 'Bamburgh', inPlan: false, nonce: 1 } });
});

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  mockIsMobile = false;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(warmSettingsModal).mockClear();
  guide.value = null;
});

describe.each([['wide', false], ['phone', true]])('WindowFirstShell — the masthead\'s wiring, %s', (_width, phone) => {
  beforeEach(() => { mockIsMobile = phone; });

  it('puts focus on ☰ when the postcode nudge leaves with nothing better to take it', () => {
    const view = draw({ homePlace: null }, { light: null });
    act(() => { screen.getByTestId('masthead-set-postcode').focus(); });
    act(() => { view.change({ homePlace: 'Newcastle' }); });
    expect(screen.queryByTestId('masthead-set-postcode')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('masthead-menu-button'));
  });

  it.each([
    ['Find', openFind],
    ['a place sheet', openSheet],
  ])('takes Find and the nudge out of the tab order under %s', async (_under, cover) => {
    const view = draw({ homePlace: null }, { light: null });
    expect(find()).not.toHaveAttribute('tabindex');
    expect(screen.getByTestId('masthead-set-postcode')).not.toHaveAttribute('tabindex');

    await cover(view);

    expect(find()).toHaveAttribute('tabindex', '-1');
    expect(screen.getByTestId('masthead-set-postcode')).toHaveAttribute('tabindex', '-1');
  });

  it('takes the dialogs down and hands Change home postcode on', async () => {
    const { props } = draw();
    await openFind();
    expect(await screen.findByTestId('plan-search')).toBeInTheDocument();
    fireEvent.click(menuRow('masthead-menu-postcode'));
    expect(screen.queryByTestId('plan-search')).toBeNull();
    expect(props.onSetPostcode).toHaveBeenCalledTimes(1);
  });

  it('takes the dialogs down and plans from home again', async () => {
    const setOrigin = vi.fn();
    draw({ origin: LAKES, setOrigin });
    await openFind();
    expect(await screen.findByTestId('plan-search')).toBeInTheDocument();
    fireEvent.click(menuRow('masthead-menu-home'));
    expect(screen.queryByTestId('plan-search')).toBeNull();
    expect(setOrigin).toHaveBeenCalledWith(null);
  });

  it('warms the settings chunk from its row', () => {
    draw();
    const row = menuRow('window-first-settings');
    expect(warmSettingsModal).not.toHaveBeenCalled();
    fireEvent.pointerEnter(row);
    expect(warmSettingsModal).toHaveBeenCalled();
  });

  // Docking needs 1024px, so the phone only ever has the sheet.
  it.each([
    ...(phone ? [] : [['a docked column', 'docked', 'wf-guide-dock']]),
    ['a sheet', 'sheet', null],
  ])('says the guide is up, shown as %s', (_as, presentation, controls) => {
    guide.value = {
      open: true, presentation, guideModal: presentation !== 'docked', page: 'plan', tracked: null,
    };
    draw();
    const row = menuRow('masthead-menu-guide');
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(row).toHaveTextContent('Close guide');
    expect(row.getAttribute('aria-controls')).toBe(controls);
  });
});

describe('WindowFirstShell — the light row across the two widths', () => {
  it.each([['wide to phone', false], ['phone to wide', true]])('keeps the focus on the nudge, %s', (_way, phone) => {
    mockIsMobile = phone;
    const view = draw({ homePlace: null }, { light: null });
    act(() => { screen.getByTestId('masthead-set-postcode').focus(); });

    mockIsMobile = !phone;
    act(() => { view.change({}); });

    expect(document.activeElement).toBe(screen.getByTestId('masthead-set-postcode'));
  });
});

describe('WindowFirstShell — the masthead\'s order and late reads', () => {
  it('draws the admin\'s health pill ahead of the Ask field\'s room', () => {
    draw({}, { healthPill: <span data-testid="health-pill">UP</span> });
    const room = screen.getByTestId('masthead-ask-room');
    expect(screen.getByTestId('health-pill').compareDocumentPosition(room)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('resolves the postcode row\'s focus target when asked, not when pressed', () => {
    mockIsMobile = true;
    const view = draw();
    fireEvent.click(menuRow('masthead-menu-postcode'));
    const [resolve] = view.props.onSetPostcode.mock.calls[0];
    const pressed = screen.getByTestId('masthead-menu-button');

    mockIsMobile = false;
    act(() => { view.change({}); });

    expect(pressed.isConnected).toBe(false);
    expect(resolve()).toBe(screen.getByTestId('masthead-menu-button'));
  });
});
