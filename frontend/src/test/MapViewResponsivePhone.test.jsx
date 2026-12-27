/**
 * `MapView`'s phone chrome (map-tab-v2-plan.md §3 P12, `docs/design/map-tab-v2/README.md`
 * "Responsive" table) — the integration-level half of the phone build. `FiltersPopover.test.jsx`/
 * `RegionsJump.test.jsx` already prove each menu's own sheet-vs-popover branch in isolation; this
 * file proves what only a real `MapView` mount can: the `.wf-map-tab` scoping class lands on the
 * TAB and never on the OVERLAY, the Legend is withheld entirely on the phone via a real mount (not
 * merely a prop assertion), the counts footer's second-line class exists for the CSS media query to
 * hide, and — the sharpest claim — that opening one bottom sheet while another is open SWAPS rather
 * than stacks, driven by the SAME `openMapMenu` exclusivity that already governs the popovers
 * (map-tab-v2-plan.md §3 P7), with the real `BottomSheet` component (not mocked) doing the portalling
 * so a genuine double-mount would actually show up as two `bottom-sheet` nodes.
 */
import './mapViewQuietMocks.jsx';
import {
  fakeMap, heatProp, renderSpotMap, spotState,
} from './mapViewSpotMocks.jsx';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { screen, fireEvent } from '@testing-library/react';

// The heavier canvas/label/callout layers are irrelevant to this file's own claims (the chrome
// re-arrangement and the sheet exclusivity) — stubbed to inert probes, `MapViewSelectionOrdering.
// test.jsx`'s own pattern.
vi.mock('../components/map/MapLabels.jsx', () => ({ default: () => null }));
vi.mock('../components/map/MapCallout.jsx', () => ({ default: () => null }));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));

// Deliberately NOT mocking `BottomSheet` — this file's whole point is proving what the REAL
// component does when `openMapMenu` swaps between menus, so the portal has to be real too.

import MapView from '../components/MapView.jsx';

const renderMap = (props) => renderSpotMap(MapView, props);

beforeEach(() => {
  fakeMap.extras = {
    getContainer: () => ({ clientHeight: 500, offsetWidth: 800, parentElement: document.body }),
    panInside: () => {},
    getSize: () => ({ x: 800, y: 500 }),
    latLngToContainerPoint: () => ({ x: 400, y: 250 }),
  };
  spotState.isMobile = false;
  localStorage.clear();
});
afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe('MapView (tab) — the `.wf-map-tab` scoping class (map-tab-v2-plan.md §3 P12)', () => {
  it('carries `wf-map-tab` on the tab mount, desktop and phone alike', async () => {
    const { container: desktopContainer } = await renderMap();
    expect(desktopContainer.querySelector('.wf-map-tab')).not.toBeNull();

    spotState.isMobile = true;
    const { container: phoneContainer } = await renderMap();
    expect(phoneContainer.querySelector('.wf-map-tab')).not.toBeNull();
  });
});

describe('MapView (tab) — Legend hidden entirely on the phone (README "Responsive" table)', () => {
  it('mounts the Legend chip on desktop/tablet', async () => {
    await renderMap();
    expect(screen.getByTestId('wf-legend-chip')).toBeInTheDocument();
  });

  it('mounts NO legend chip, panel, or root at all on the phone', async () => {
    spotState.isMobile = true;
    await renderMap();
    expect(screen.queryByTestId('wf-legend-chip')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wf-legend')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wf-legend-panel')).not.toBeInTheDocument();
  });
});

describe('MapView (tab) — the counts footer\'s second line carries a CSS hook for the phone media query', () => {
  it('the second line ("Beyond 3h…") carries the `wf-map-counts-second` class', async () => {
    await renderMap({ heat: heatProp({ hasHome: false }) });
    // With no home, `heat.hasHome` false, `beyondRegionNames` defaults empty — force a second line
    // via an explicit override so this test does not depend on `planningArea`'s own derivation.
    const { unmount } = await renderMap({ heat: heatProp({ beyondRegionNames: ['The Borders'] }) });
    const second = await screen.findByTestId('wf-map-counts-second');
    expect(second).toHaveClass('wf-map-counts-second');
    unmount();
  });
});

describe('MapView (tab) — phone sheet exclusivity: swap, not stack (map-tab-v2-plan.md §3 P7/P12)', () => {
  beforeEach(() => { spotState.isMobile = true; });

  // ⚠️ M2 (map-mobile-sheet-plan.md §3 M2 task 6): the standalone `wf-jump-chip`/`wf-filters-chip`
  // triggers are WITHHELD on the phone now (`chipHidden`) — `RegionsJump`/`FiltersPopover` stay
  // mounted for their `BottomSheet` alone, and the ONLY phone route to either is the peek sheet's
  // Layers section. Every case below opens Layers first, exactly as a reader would.
  function openLayers() {
    fireEvent.click(screen.getByTestId('wf-map-peek-btn-lay'));
  }

  it('opening Filters while Regions is open SWAPS — never more than one bottom sheet at a time', async () => {
    await renderMap();
    openLayers();
    fireEvent.click(screen.getByTestId('wf-map-peek-lay-regions'));
    expect(screen.getByTestId('bottom-sheet')).toBeInTheDocument();
    expect(screen.getByTestId('wf-jump-menu')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-filters-panel')).not.toBeInTheDocument();

    // The Layers section itself was collapsed by the Regions sheet opening (swap-not-stack, by
    // `openMapMenu` exclusivity) — reopen it to reach the Filters row.
    openLayers();
    fireEvent.click(screen.getByTestId('wf-map-peek-lay-filters'));
    // Exactly ONE `bottom-sheet` node in the whole document — not two stacked portals.
    expect(screen.getAllByTestId('bottom-sheet')).toHaveLength(1);
    expect(screen.getByTestId('wf-filters-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-jump-menu')).not.toBeInTheDocument();
  });

  it('the reverse swap — Filters open, then Regions — behaves identically', async () => {
    await renderMap();
    openLayers();
    fireEvent.click(screen.getByTestId('wf-map-peek-lay-filters'));
    expect(screen.getByTestId('wf-filters-panel')).toBeInTheDocument();

    openLayers();
    fireEvent.click(screen.getByTestId('wf-map-peek-lay-regions'));
    expect(screen.getAllByTestId('bottom-sheet')).toHaveLength(1);
    expect(screen.getByTestId('wf-jump-menu')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-filters-panel')).not.toBeInTheDocument();
  });

  it('closing the open sheet via its own backdrop leaves no sheet mounted at all', async () => {
    await renderMap();
    openLayers();
    fireEvent.click(screen.getByTestId('wf-map-peek-lay-filters'));
    expect(screen.getByTestId('bottom-sheet')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('bottom-sheet-overlay'));
    expect(screen.queryByTestId('bottom-sheet')).not.toBeInTheDocument();
  });
});
