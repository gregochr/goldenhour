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

const ctx = () => ({
  briefing: { generatedAt: `${TODAY}T12:00:00`, hotTopics: [] },
  loading: false,
  // The heat strip's thumbnails replaced the day rail's tiles at P2 (plan D1). Empty here, with an
  // empty catalogue beside it: the strip withdraws entirely without spots to draw, which keeps
  // these files about the shell's wiring rather than about a canvas.
  heatStripCards: [],
  heatSpots: [],
  heatPointSets: new Map(),
  windowCards: [],
  paneItems: [],
  upcomingEvents: [],
  travelDayDates: new Set(),
  evaluationScores: new Map(),
  scoreIndex: new Map(),
  reachById: new Map(),
  todayStr: TODAY,
  tomorrowStr: '2026-08-09',
  homePlace: 'Newcastle',
  isPro: true,
  isLiteUser: false,
  reachLens: {
    tier: { id: '45', label: '45 min', limitMinutes: 45 },
    tierId: '45',
    defaultTier: { id: '45', label: '45 min', limitMinutes: 45 },
    defaultTierId: '45',
    weekend: false,
    overridden: false,
    locked: false,
    selectTier: vi.fn(),
    resetToDefault: vi.fn(),
  },
  ratingLens: {
    floor: { id: 'any', min: null, label: 'Any rating' },
    floorId: 'any',
    minRating: null,
    selectFloor: vi.fn(),
  },
});

function draw(overrides = {}, extra = {}) {
  let context = { ...ctx(), ...overrides };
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

  it('takes the dialogs down before Change home postcode opens its own', async () => {
    const { props } = draw();
    await openFind();
    expect(await screen.findByTestId('plan-search')).toBeInTheDocument();
    fireEvent.click(menuRow('masthead-menu-postcode'));
    expect(screen.queryByTestId('plan-search')).toBeNull();
    expect(props.onSetPostcode).toHaveBeenCalledTimes(1);
  });

  it('takes the dialogs down before it plans from home again', async () => {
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
    expect(warmSettingsModal).not.toHaveBeenCalled();
    fireEvent.pointerEnter(menuRow('window-first-settings'));
    expect(warmSettingsModal).toHaveBeenCalled();
  });

  it.each([
    ['docked', 'wf-guide-dock'],
    ['sheet', null],
  ])('says the guide is up while it is %s', (presentation, controls) => {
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
