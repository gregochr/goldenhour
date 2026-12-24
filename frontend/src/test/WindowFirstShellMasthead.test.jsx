import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { openMapView, registerMapDoor } from './shellMapDoor.js';
import { useMapScreen } from '../context/MapScreenContext.jsx';
import { getTodaysLight } from '../api/lightApi.js';

/**
 * The Plan's masthead, and specifically the status pill it inherited from the app header it
 * replaced.
 *
 * <p>Scoped its own file the way {@code WindowFirstShellTabs} and {@code WindowFirstShellSheet} are:
 * every rule here is about how the shell JOINS the pill to the masthead — that it is a slot rather
 * than a component, where it sits among the two buttons, and that a dead backend cannot take it with
 * the pane. None of those is reachable from {@code HealthIndicator}'s own test, which knows nothing
 * about a masthead.
 */
const TODAY = '2026-08-08';

// The phone masthead (map-mobile-compact-plan.md C1) is a `useIsMobile()` branch in the shell. jsdom's
// `matchMedia` defaults to the desktop answer, so every pre-existing test here keeps meaning what it
// did; the phone twins at the bottom flip this flag.
let mockIsMobile = false;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));
// The AWAY light comes from the provider's context (ux-findings-plan.md F1); this spy pins that the shell asks for none.
vi.mock('../api/lightApi.js', () => ({ getTodaysLight: vi.fn() }));

/** Stands in for the real pill — this file's subject is the slot, not what fills it. */
const PILL = <span data-testid="health-indicator">UP</span>;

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

const renderShell = (extraProps = {}, ctxOverrides = {}) => {
  vi.spyOn(briefingContext, 'useWindowFirstBriefing')
    .mockReturnValue({ ...ctx(), ...ctxOverrides });
  const props = {
    onOpenSettings: vi.fn(), onSignOut: vi.fn(), onShowOnMap: vi.fn(), locations: [], registerOpenMap: registerMapDoor,
    ...extraProps,
  };
  return { ...props, ...render(<WindowFirstShell {...props} />) };
};

beforeEach(() => {
  localStorage.clear();
  mockIsMobile = false;
  getTodaysLight.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe('WindowFirstShell — the masthead status pill', () => {
  // The admin gate in full, and it is the same one the Operations tab uses: `App` holds `isAdmin`
  // and withholds the node, so nothing role-shaped crosses this boundary (plan §5c). A pilot user
  // has no use for a build id or a WorldTides latency, which is why the arm shipped without it.
  it('renders no pill when no node was handed over', () => {
    renderShell();
    expect(screen.queryByTestId('health-indicator')).toBeNull();
    // The rest of the masthead is unaffected — the gap collapses on its own.
    expect(screen.getByTestId('masthead-menu-button')).toBeInTheDocument();
  });

  it('renders the pill in the masthead when one is handed over', () => {
    renderShell({ healthPill: PILL });
    const masthead = screen.getByTestId('window-first-masthead');
    expect(masthead).toContainElement(screen.getByTestId('health-indicator'));
  });

  // Reading first, then the control. The pill sits ahead of the ☰ menu it used to sit beside the cog and Sign out for.
  it('places it ahead of the ☰ menu button', () => {
    renderShell({ healthPill: PILL });
    const pill = screen.getByTestId('health-indicator');
    const cog = screen.getByTestId('masthead-menu-button');
    expect(pill.compareDocumentPosition(cog) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  /**
   * The case the pill exists for. `contentDisabled` is `opacity-50 pointer-events-none`, and the
   * masthead is deliberately outside it so a DOWN backend cannot strand a reader with no working
   * control — this file's own component says so at length about the cog and Sign out. The pill is
   * the one element in that row whose whole purpose is the DOWN state: greying it would make the
   * status readout unreadable and unopenable at exactly the moment it is the only thing worth
   * reading.
   */
  it('stays outside the greying a DOWN backend applies to the pane', () => {
    renderShell({ healthPill: PILL, contentDisabled: true });

    const masthead = screen.getByTestId('window-first-masthead');
    expect(masthead.className).not.toContain('pointer-events-none');
    expect(masthead.className).not.toContain('opacity-50');
    // And the pane it is NOT part of does take the treatment, so this is a statement about where
    // the boundary is rather than about the treatment having been dropped.
    expect(screen.getByTestId('window-first-pane').className).toContain('pointer-events-none');
  });
});

/**
 * The lit band — the masthead's second job.
 *
 * <p>The arm shipped with a slim bar that had brand presence taken out of it: a 20px wordmark, no
 * kicker, and a spine reduced to a tick. This restores the presence without restoring the height,
 * and gives the band something to do — the rule under the wordmark draws today's light, so the top
 * of the screen is the first piece of forecast rather than ornament.
 *
 * <p>Everything about how the rule itself is drawn lives in {@code MastheadToday.test.jsx}. What is
 * pinned here is only what the shell is responsible for: which lockup it asks for, that the band is
 * part of the masthead, and that the nudge always has somewhere to go.
 */
describe('WindowFirstShell — the lit band', () => {
  const LIGHT = {
    label: 'Home · NE66 1NG',
    shortLabel: 'NE66 1NG',
    civilDawn: '05:32',
    sunrise: '06:04',
    sunset: '19:58',
    civilDusk: '20:31',
  };

  it('asks for the masthead lockup, which carries the wordmark', () => {
    // Not `compact`. That variant drops the kicker and takes the wordmark to 20px, which is the
    // flatness this work exists to fix — and it is still in use elsewhere, so a revert here would
    // be invisible to every other test.
    renderShell();

    expect(screen.getByTestId('brand-lockup')).toHaveAttribute('data-variant', 'masthead');
    expect(screen.getByRole('heading', { name: /PhotoCast/ })).toBeInTheDocument();
  });

  it('puts today\'s light inside the band, after the lockup, with no gradient rule', () => {
    renderShell({ light: LIGHT });
    const masthead = screen.getByTestId('window-first-masthead');

    expect(masthead).toContainElement(screen.getByTestId('masthead-today'));
    const lockup = screen.getByTestId('brand-lockup');
    expect(lockup.compareDocumentPosition(screen.getByTestId('masthead-today'))
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId('masthead-light-rule')).toBeNull();
    expect(screen.queryByTestId('window-first-tickline')).toBeNull();
  });

  it('hands the day straight through, rather than deriving one of its own', () => {
    renderShell({ light: LIGHT });
    expect(screen.getByTestId('masthead-sunrise')).toHaveTextContent('06:04');
    expect(screen.getByTestId('masthead-sunrise')).not.toHaveTextContent('blue');
    expect(screen.getByTestId('masthead-sunset')).toHaveTextContent('19:58');
  });

  it('sends the nudge to the postcode field when one handler is given', () => {
    // ⚠️ `homePlace: null` as well as `light: null`. `homePlace` is the AUTHORITY for this state
    // and the light is consulted only while it is unknown, so a fixture with a saved home renders
    // the origin button and this test would look for a control that is not there. That narrowing is
    // deliberate — see `MastheadToday`'s nudge-focus note.
    const onSetPostcode = vi.fn();
    renderShell({ light: null, onSetPostcode }, { homePlace: null });

    fireEvent.click(screen.getByTestId('masthead-set-postcode'));
    expect(onSetPostcode).toHaveBeenCalledTimes(1);
  });

  it('falls back to plain Settings rather than leaving the nudge inert', () => {
    // The nudge's whole job is getting a postcode saved. A caller that forgets the focused handler
    // should get the general settings screen, not a button that does nothing — a dead end here
    // leaves the rule permanently dim, which is the state the nudge exists to end.
    const { onOpenSettings } = renderShell({ light: null }, { homePlace: null });

    fireEvent.click(screen.getByTestId('masthead-set-postcode'));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  /**
   * The band's control inventory, which M3 doubled.
   *
   * <p>Before the tick line it was exactly ⚙ and Sign out, plus a nudge in the one state that needs
   * one — and two sibling files still assert that pair. What the tick line adds is fixed and
   * enumerable: an origin button, a search affordance, and a home button ONLY while the origin has
   * moved. Asserted as the whole set rather than as a count, because a count passes when one
   * control is swapped for another — which is precisely the substitution a later phase could make
   * without noticing.
   */
  it('⚠️ keeps the home when only the LIGHT says there is no home: no nudge', () => {
    // `homePlace` is the authority; a stale or 204 light beside a saved home must not draw the nudge, which is what an
    // OR did on the round trip right after a reader saved their postcode.
    renderShell({ light: null });

    expect(screen.queryByTestId('masthead-set-postcode')).toBeNull();
  });

  it('carries exactly Find and the ☰ menu at home, and no way home (the menu has it)', () => {
    renderShell({ light: LIGHT });
    const masthead = screen.getByTestId('window-first-masthead');

    expect(within(masthead).getAllByRole('button').map((b) => b.getAttribute('data-testid')))
      .toEqual(['window-first-search', 'masthead-menu-button']);
    expect(screen.queryByTestId('window-first-origin-home')).toBeNull();
    expect(screen.queryByTestId('masthead-set-postcode')).toBeNull();
  });

  it('puts the nudge where the sunrise and sunset would be, beside the Find field and the menu', () => {
    renderShell({ light: null }, { homePlace: null });
    const masthead = screen.getByTestId('window-first-masthead');

    expect(within(masthead).getAllByRole('button').map((b) => b.getAttribute('data-testid')))
      .toEqual(['masthead-set-postcode', 'window-first-search', 'masthead-menu-button']);
    expect(screen.getByTestId('masthead-set-postcode')).toHaveAccessibleName('Set a postcode to see sunrise and sunset');
  });

  it('stays out of the greying a DOWN backend applies, like the rest of the band', () => {
    // The nudge is a route to a setting, and the pane being dead is no reason to close it.
    renderShell({ light: null, contentDisabled: true }, { homePlace: null });

    expect(screen.getByTestId('masthead-set-postcode').closest('.pointer-events-none')).toBeNull();
  });
});

/**
 * The compact PHONE masthead (map-mobile-compact-plan.md C1, README §1–§2), and the proof that
 * every width above it is untouched.
 *
 * <p>Each phone test has a desktop twin asserting the opposite, because a branch that fired on both
 * would pass the phone half alone. The desktop arm is the pre-existing control set — cog, Sign out,
 * kicker, tick line with times — asserted again here under the SAME mocked hook.
 */
describe('WindowFirstShell — the compact phone masthead', () => {
  const LIGHT = {
    label: 'Home · NE66 1NG',
    shortLabel: 'NE66 1NG',
    civilDawn: '05:32',
    sunrise: '06:04',
    sunset: '19:58',
    civilDusk: '20:31',
  };
  /** A pane that draws the origin the view hands it for the window control's pull-down (`originSlot`). */
  function OriginProbe() {
    const mapScreen = useMapScreen();
    return <div data-testid="map-pane">{mapScreen?.originSlot}</div>;
  }
  const MAP = <OriginProbe />;
  const LAKES = { name: 'The Lake District', baseName: 'Keswick' };
  const DOT = <span data-testid="health-dot">dot</span>;
  const LINE = <button type="button" data-testid="health-status-line">UP</button>;
  const openMenu = () => fireEvent.click(screen.getByTestId('masthead-menu-button'));
  const mapTab = () => openMapView();

  describe('on the phone', () => {
    beforeEach(() => { mockIsMobile = true; });

    it('draws the compact lockup: no kicker, wordmark kept as the page heading', () => {
      renderShell({ light: LIGHT });
      expect(screen.getByTestId('brand-lockup')).toHaveAttribute('data-variant', 'compact');
      expect(screen.queryByText('Field guide to light')).toBeNull();
      expect(screen.getByRole('heading', { name: /PhotoCast/ })).toBeInTheDocument();
    });

    it('renders no cog and no Sign out button at rest — they live in the ☰ menu', () => {
      renderShell({ light: LIGHT });
      expect(screen.queryByTestId('window-first-settings')).toBeNull();
      expect(screen.queryByTestId('window-first-signout')).toBeNull();
      expect(screen.getByTestId('masthead-menu-button')).toBeInTheDocument();
    });

    it('draws sunrise over sunset between the wordmark and ⌕ Find (screen-spec.md section 4)', () => {
      renderShell({ light: LIGHT });
      const row = screen.getByTestId('window-first-mast-row');
      const button = within(row).getByTestId('masthead-light-button');
      expect(button).toHaveTextContent('06:04 19:58');
      expect(screen.getByTestId('brand-lockup').compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING)
        .toBeTruthy();
      expect(button.compareDocumentPosition(within(row).getByTestId('window-first-search'))
        & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.queryByTestId('masthead-today')).toBeNull();
    });

    it('is ONE line: no tick line, no origin chip, Find in the brand row beside the menu', () => {
      renderShell({ light: LIGHT });
      const row = screen.getByTestId('window-first-mast-row');
      expect(within(row).getByTestId('window-first-search')).toHaveClass('wf-mast-find');
      expect(within(row).getByTestId('window-first-search')).toHaveAccessibleName('Find');
      expect(within(row).getByTestId('masthead-menu-button')).toBeInTheDocument();
      expect(screen.queryByTestId('window-first-tickline')).toBeNull();
      expect(screen.queryByTestId('window-first-origin-chip')).toBeNull();
      expect(screen.queryByTestId('window-first-origin-home')).toBeNull();
    });

    it('draws "Set a postcode" in the row itself, not on a line of its own', () => {
      renderShell({ light: null }, { homePlace: null });
      const row = screen.getByTestId('window-first-mast-row');
      expect(within(row).getByTestId('masthead-set-postcode')).toHaveAccessibleName('Set a postcode');
      expect(screen.queryByTestId('window-first-tickline')).toBeNull();
      expect(within(row).getByTestId('window-first-search')).toBeInTheDocument();
    });

    it('takes Find out of the Tab order while the search panel covers the masthead, like the tick line did', () => {
      renderShell({ light: LIGHT });
      const find = screen.getByTestId('window-first-search');
      expect(find).not.toHaveAttribute('tabindex');
      fireEvent.click(find);
      expect(screen.getByTestId('window-first-search')).toHaveAttribute('tabindex', '-1');
    });

    it('offers no Find on Operations, which has no meaning for a pick', () => {
      renderShell({ light: LIGHT, operationsPane: <div>ops</div>, operationsOpen: true });
      expect(screen.queryByTestId('window-first-search')).toBeNull();
    });

    it('names an away origin from the ☰ menu, whose row sends the reader home', () => {
      const setOrigin = vi.fn();
      renderShell({ light: LIGHT }, { origin: LAKES, setOrigin });
      openMenu();
      const row = screen.getByTestId('masthead-menu-home');
      expect(row).toHaveTextContent('Plan from home again · from Keswick');
      fireEvent.click(row);
      expect(setOrigin).toHaveBeenCalledWith(null);
      expect(screen.queryByTestId('masthead-menu')).toBeNull();
      // Focus is on the ☰ button, which outlives the origin it removed.
      expect(document.activeElement).toBe(screen.getByTestId('masthead-menu-button'));
    });

    it('has no such row at home', () => {
      renderShell({ light: LIGHT });
      openMenu();
      expect(screen.queryByTestId('masthead-menu-home')).toBeNull();
    });

    it('names an away origin in the light ("At Keswick", the away times) and never shows home\'s', async () => {
      renderShell({ light: LIGHT }, {
        origin: { id: 3, ...LAKES }, setOrigin: vi.fn(), awayLight: { ...LIGHT, label: 'Keswick', sunrise: '06:09', sunset: '19:50' },
      });
      expect(screen.getByTestId('masthead-today-away')).toHaveTextContent('At Keswick');
      expect(screen.getByTestId('masthead-light-button')).toHaveTextContent('06:09 19:50');
      expect(screen.queryByText('06:04')).toBeNull();
    });

    it('away with no light for the origin (404): the label alone, never home\'s times', async () => {
      renderShell({ light: LIGHT }, { origin: { id: 3, ...LAKES }, setOrigin: vi.fn() });
      expect(screen.getByTestId('masthead-today-phone-name')).toHaveTextContent('At Keswick');
      expect(screen.queryByText('06:04')).toBeNull();
    });

    it('closeShellLayers closes the light popover, like the ☰ menu', () => {
      renderShell({ light: LIGHT }, {});
      fireEvent.click(screen.getByTestId('masthead-light-button'));
      expect(screen.getByTestId('masthead-light-popover')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('further-ahead-jump'));
      expect(screen.queryByTestId('masthead-light-popover')).toBeNull();
    });

    it('closeShellLayers closes the lens popovers too (Fell F5d), and no history entry is written to open one', () => {
      const before = window.history.length;
      renderShell({}, {});
      fireEvent.click(screen.getByTestId('window-first-lens-floors-trigger'));
      expect(screen.getByTestId('window-first-lens-floors')).toBeInTheDocument();
      expect(window.history.length).toBe(before);
      fireEvent.click(screen.getByTestId('further-ahead-jump'));
      expect(screen.queryByTestId('window-first-lens-floors')).toBeNull();
      fireEvent.click(screen.getByTestId('window-first-lens-tiers-trigger'));
      expect(screen.getByTestId('window-first-lens-tiers')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('further-ahead-jump'));
      expect(screen.queryByTestId('window-first-lens-tiers')).toBeNull();
    });

    it('opening the ☰ menu, the light popover or Find closes an open lens popover (the masthead is above its catcher)', () => {
      renderShell({ light: LIGHT }, {});
      const open = () => fireEvent.click(screen.getByTestId('window-first-lens-tiers-trigger'));
      open();
      expect(screen.getByTestId('window-first-lens-tiers')).toBeInTheDocument();
      openMenu();
      expect(screen.queryByTestId('window-first-lens-tiers')).toBeNull();
      expect(screen.getByTestId('masthead-menu')).toBeInTheDocument();
      fireEvent.keyDown(screen.getByTestId('masthead-menu'), { key: 'Escape' });
      open();
      fireEvent.click(screen.getByTestId('masthead-light-button'));
      expect(screen.queryByTestId('window-first-lens-tiers')).toBeNull();
      expect(screen.getByTestId('masthead-light-popover')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('masthead-light-catcher'));
      open();
      fireEvent.click(screen.getByTestId('window-first-search'));
      expect(screen.queryByTestId('window-first-lens-tiers')).toBeNull();
    });

    it('does not reopen a lens popover after a width round-trip', () => {
      const { rerender } = renderShell({}, {});
      fireEvent.click(screen.getByTestId('window-first-lens-floors-trigger'));
      expect(screen.getByTestId('window-first-lens-floors')).toBeInTheDocument();
      mockIsMobile = false;
      rerender(<WindowFirstShell {...{ onOpenSettings: vi.fn(), onSignOut: vi.fn(), onShowOnMap: vi.fn(), locations: [], registerOpenMap: registerMapDoor }} />);
      mockIsMobile = true;
      rerender(<WindowFirstShell {...{ onOpenSettings: vi.fn(), onSignOut: vi.fn(), onShowOnMap: vi.fn(), locations: [], registerOpenMap: registerMapDoor }} />);
      expect(screen.queryByTestId('window-first-lens-floors')).toBeNull();
    });

    it('"Times for another place ›" opens Find', async () => {
      renderShell({ light: LIGHT });
      fireEvent.click(screen.getByTestId('masthead-light-button'));
      fireEvent.click(screen.getByTestId('masthead-light-another'));
      expect(screen.queryByTestId('masthead-light-popover')).toBeNull();
      // Find really opened: its panel is up, and the masthead's own Find steps out of the tab order beneath it.
      expect(await screen.findByTestId('plan-search-panel')).toBeInTheDocument();
      expect(screen.getByTestId('window-first-search')).toHaveAttribute('tabindex', '-1');
    });

    it('closes the popover when the light goes away (an origin with no light), rather than reopening it unasked', async () => {
      const setOrigin = vi.fn();
      const { rerender, ...rest } = renderShell({ light: LIGHT }, { setOrigin });
      fireEvent.click(screen.getByTestId('masthead-light-button'));
      expect(screen.getByTestId('masthead-light-popover')).toBeInTheDocument();
      getTodaysLight.mockResolvedValue(null);
      vi.spyOn(briefingContext, 'useWindowFirstBriefing')
        .mockReturnValue({ ...ctx(), setOrigin, origin: { id: 3, ...LAKES } });
      rerender(<WindowFirstShell {...rest} />);
      await waitFor(() => expect(screen.queryByTestId('masthead-light-popover')).toBeNull());
      vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue({ ...ctx(), setOrigin });
      rerender(<WindowFirstShell {...rest} />);
      expect(screen.queryByTestId('masthead-light-popover')).toBeNull();
    });

    it('does not carry an open popover over to the desktop width', () => {
      const { rerender, ...rest } = renderShell({ light: LIGHT });
      fireEvent.click(screen.getByTestId('masthead-light-button'));
      mockIsMobile = false;
      rerender(<WindowFirstShell {...rest} />);
      expect(screen.queryByTestId('masthead-light-popover')).toBeNull();
      mockIsMobile = true;
      rerender(<WindowFirstShell {...rest} />);
      expect(screen.queryByTestId('masthead-light-popover')).toBeNull();
    });

    it('the nudge still routes through closeShellLayers: it closes an open ☰ menu first, then opens settings once', () => {
      const onSetPostcode = vi.fn();
      renderShell({ light: null, onSetPostcode }, { homePlace: null });
      openMenu();
      fireEvent.click(screen.getByTestId('masthead-set-postcode'));
      expect(screen.queryByTestId('masthead-menu')).toBeNull();
      expect(onSetPostcode).toHaveBeenCalledTimes(1);
    });

    it('draws the admin dot beside ⋯ and NO pill; draws neither for a reader handed none', () => {
      const { unmount } = renderShell({ healthPill: PILL, healthDot: DOT });
      const masthead = screen.getByTestId('window-first-masthead');
      expect(masthead).toContainElement(screen.getByTestId('health-dot'));
      expect(screen.queryByTestId('health-indicator')).toBeNull();
      unmount();
      renderShell();
      expect(screen.queryByTestId('health-dot')).toBeNull();
    });

    it('places the dot ahead of the ⋯ button and outside a DOWN backend\'s greying', () => {
      renderShell({ healthDot: DOT, contentDisabled: true });
      const dot = screen.getByTestId('health-dot');
      expect(dot.compareDocumentPosition(screen.getByTestId('masthead-menu-button'))
        & Node.DOCUMENT_POSITION_FOLLOWING).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(dot.closest('.pointer-events-none')).toBeNull();
    });

    it('shows the status line in the menu for an admin and not for anyone else', () => {
      const { unmount } = renderShell({ healthStatusLine: LINE });
      openMenu();
      expect(screen.getByTestId('health-status-line')).toBeInTheDocument();
      unmount();
      renderShell();
      openMenu();
      expect(screen.queryByTestId('health-status-line')).toBeNull();
    });

    it('the menu\'s Settings row runs the cog\'s handler', () => {
      const { onOpenSettings } = renderShell();
      openMenu();
      fireEvent.click(screen.getByTestId('window-first-settings'));
      expect(onOpenSettings).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('masthead-menu')).toBeNull();
    });

    it('the menu\'s Sign out row signs out', () => {
      const { onSignOut } = renderShell();
      openMenu();
      fireEvent.click(screen.getByTestId('window-first-signout'));
      expect(onSignOut).toHaveBeenCalledTimes(1);
    });

    it('Change home postcode runs the nudge\'s handler, naming ⋯ as the focus fallback', () => {
      const onSetPostcode = vi.fn();
      renderShell({ onSetPostcode });
      openMenu();
      fireEvent.click(screen.getByTestId('masthead-menu-postcode'));

      expect(onSetPostcode).toHaveBeenCalledTimes(1);
      const resolve = onSetPostcode.mock.calls[0][0];
      expect(resolve()).toBe(screen.getByTestId('masthead-menu-button'));
    });

    it('Change home postcode falls back to plain Settings when no handler was given', () => {
      const { onOpenSettings } = renderShell();
      openMenu();
      fireEvent.click(screen.getByTestId('masthead-menu-postcode'));
      expect(onOpenSettings).toHaveBeenCalledTimes(1);
    });

    it('keeps one menu through a rotation to a tablet and back: the shell holds its state and the button is drawn at every width', () => {
      const { rerender, ...rest } = renderShell();
      openMenu();
      expect(screen.getByTestId('masthead-menu')).toBeInTheDocument();

      mockIsMobile = false;
      rerender(<WindowFirstShell {...rest} />);
      expect(screen.getByTestId('masthead-menu-button')).toHaveAttribute('aria-expanded', 'true');
      mockIsMobile = true;
      rerender(<WindowFirstShell {...rest} />);

      expect(screen.getByTestId('masthead-menu-button')).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getAllByTestId('masthead-menu-button')).toHaveLength(1);
    });

    it('closes the menu when the reader jumps to Further ahead (closeShellLayers takes it down)', () => {
      renderShell({}, { });
      openMenu();
      expect(screen.getByTestId('masthead-menu')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('further-ahead-jump'));
      expect(screen.queryByTestId('masthead-menu')).toBeNull();
    });

    it('the masthead is the same with the map view open: the view\'s own header carries Find, and the origin rides the pull-down (D12, F5e)', () => {
      renderShell({ light: LIGHT, mapPane: MAP }, { });
      mapTab();
      // Inert behind the view, but not rewritten for it: still the one line, with no tick line and no origin chip.
      expect(screen.queryByTestId('window-first-tickline')).toBeNull();
      expect(screen.queryByTestId('window-first-origin-chip')).toBeNull();
      expect(screen.getByTestId('map-screen-find')).toBeInTheDocument();
      // On a phone the origin is the quiet "from Home" button, named in full; it is handed to the pane for the pull-down.
      expect(screen.getByTestId('map-screen-facts')).not.toContainElement(screen.getByTestId('map-screen-origin'));
      expect(screen.getByTestId('map-screen-origin')).toHaveTextContent('from Home');
      expect(screen.getByTestId('map-screen-origin')).toHaveAccessibleName('Plan from: Home, Newcastle. Change');
    });

    it('keeps the nudge on the Map tab with no postcode, a button into settings', () => {
      renderShell({ light: null, mapPane: MAP }, { homePlace: null });
      mapTab();
      expect(screen.getByTestId('masthead-set-postcode')).toHaveAttribute('data-unset', 'true');
    });

    describe('the light popover at an away origin', () => {
      it('keeps the light popover open for an origin that has a light where home has none', () => {
        mockIsMobile = true;
        renderShell({}, {
          origin: { id: 3, ...LAKES }, setOrigin: vi.fn(),
          awayLight: { ...LIGHT, label: 'Keswick', sunrise: '06:09', sunset: '19:50' },
        });

        fireEvent.click(screen.getByTestId('masthead-light-button'));

        expect(screen.getByTestId('masthead-light-popover')).toBeInTheDocument();
      });
    });
  });

  describe('off the phone (desktop and tablet provably unchanged)', () => {
    it('keeps the masthead lockup with its kicker, the ☰ menu with Settings and Sign out, and today\'s light', () => {
      renderShell({ light: LIGHT, healthPill: PILL, healthDot: DOT, healthStatusLine: LINE });
      expect(screen.getByTestId('brand-lockup')).toHaveAttribute('data-variant', 'masthead');
      expect(screen.getByRole('heading', { name: /PhotoCast/ })).toBeInTheDocument();
      expect(screen.getByTestId('masthead-menu-button')).toBeInTheDocument();
      openMenu();
      expect(screen.getByTestId('window-first-settings')).toBeInTheDocument();
      expect(screen.getByTestId('window-first-signout')).toBeInTheDocument();
      expect(screen.getByTestId('masthead-sunrise')).toHaveTextContent('06:04');
      expect(screen.getByTestId('health-indicator')).toBeInTheDocument();
    });

    it('labels the desktop and tablet light "Today", as a statement and not a control, with Find a field in the row', () => {
      renderShell({ light: LIGHT });
      expect(screen.getByTestId('masthead-today-label')).toHaveTextContent(/^Today$/);
      expect(screen.getByTestId('masthead-today').querySelector('button')).toBeNull();
      expect(screen.getByTestId('window-first-search')).toHaveClass('wf-findfield');
      expect(screen.queryByTestId('masthead-light-button')).toBeNull();
      openMenu();
      expect(screen.queryByTestId('masthead-menu-home')).toBeNull();
    });

    it('away: "Today at Keswick" with the away times, undone from the ☰ menu (the same row as the phone)', async () => {
      const setOrigin = vi.fn();
      renderShell({ light: LIGHT }, {
        origin: { id: 3, ...LAKES }, setOrigin, awayLight: { ...LIGHT, label: 'Keswick', sunrise: '06:09', sunset: '19:50' },
      });
      expect(screen.getByText('Today at Keswick')).toBeInTheDocument();
      expect(screen.getByTestId('masthead-sunrise')).toHaveTextContent('06:09');
      expect(screen.queryByText('06:04')).toBeNull();
      openMenu();
      fireEvent.click(screen.getByTestId('masthead-menu-home'));
      expect(setOrigin).toHaveBeenCalledWith(null);
    });

    it('away with no light for the origin (404): "Today at Keswick" alone, never home\'s times', async () => {
      renderShell({ light: LIGHT }, { origin: { id: 3, ...LAKES }, setOrigin: vi.fn() });
      expect(screen.getByText('Today at Keswick')).toBeInTheDocument();
      expect(screen.queryByTestId('masthead-sunrise')).toBeNull();
      expect(screen.queryByText('06:04')).toBeNull();
    });

    it('draws nothing for an unresolved home light (a failed fetch is no claim)', () => {
      renderShell({ light: undefined });
      expect(screen.queryByTestId('masthead-today')).toBeNull();
      expect(screen.queryByTestId('masthead-set-postcode')).toBeNull();
    });

    it('renders none of the phone-only chrome (the ☰ menu is every width\'s, but its status line is the phone\'s)', () => {
      renderShell({ light: LIGHT, healthDot: DOT, healthStatusLine: LINE });
      openMenu();
      expect(screen.queryByTestId('masthead-phone-times')).toBeNull();
      expect(screen.queryByTestId('window-first-mast-row')).toBeNull();
      expect(screen.queryByTestId('health-dot')).toBeNull();
      expect(screen.queryByTestId('health-status-line')).toBeNull();
    });

    it('asks for no light of its own: the provider fetches the away one, once, and hands it over', () => {
      renderShell({ light: LIGHT }, { origin: { id: 3, ...LAKES }, setOrigin: vi.fn() });
      expect(getTodaysLight).not.toHaveBeenCalled();
    });

    it('keeps the nudge, a button into settings, in the unset state here too', () => {
      renderShell({ light: null }, { homePlace: null });
      expect(screen.getByTestId('masthead-set-postcode')).toHaveAttribute('data-unset', 'true');
    });
  });
});
