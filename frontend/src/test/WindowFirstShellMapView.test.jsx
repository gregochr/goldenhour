import React, {
  useEffect, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import { AskProvider } from '../context/AskContext.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { useMapScreen } from '../context/MapScreenContext.jsx';
import { markEscapeAnswered } from '../utils/mapEscape.js';
import { parseMapRoute } from '../utils/mapRoute.js';
import { installViewport, resetViewport } from './askViewport.js';
import { matrixCtx, shellCtx, TODAY } from './askShellHarness.jsx';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { __inspectForTests } from '../utils/dialogHistory.js';
import { openMapView, registerMapDoor } from './shellMapDoor.js';

/**
 * The map view (`docs/engineering/one-screen-plan.md` O1), through the real shell: `openMap` per door, the region that
 * is deliberately not a dialog, the inert screen, scroll and focus return, the layer url, Back order, Escape, the
 * load-time route, Find in both contexts and the Ask entries with the view open.
 *
 * <p>`App` is not mounted: `onOpenMapTab` is a spy (`App.openMapTabFromPlan`) and the pane is a stub that does what
 * `MapView` does with the view's context (publishes the header and route, portals the window control into the header,
 * and publishes an Escape ladder).
 */
vi.mock('../api/askApi.js', async (original) => {
  const real = await original();
  return {
    ...real, getReady: vi.fn(), ask: vi.fn(), getAskSettings: vi.fn(),
  };
});
import { getAskSettings, getReady } from '../api/askApi.js';
import { readyResponse, settings } from './askFixtures.js';
vi.mock('../api/almanacApi.js', () => ({
  ALMANAC_DAYS: 90,
  getAlmanac: vi.fn().mockResolvedValue({
    builtFor: '2026-10-05', bands: null, counts: null, conditions: [], entries: [],
  }),
}));
vi.mock('../api/areasApi.js', () => ({ fetchAreaDirectory: vi.fn(), fetchAreaOutlook: vi.fn() }));
import { fetchAreaDirectory, fetchAreaOutlook } from '../api/areasApi.js';

const seen = vi.hoisted(() => ({ search: null }));
vi.mock('../components/PlanSearch.jsx', () => ({
  default: (props) => {
    seen.search = props;
    return <div data-testid="plan-search-panel" />;
  },
}));

vi.setConfig({ testTimeout: 30000 });

const mounts = { count: 0, unmounts: 0 };

/** The best star the stub publishes is 4★ while the window's own best would be 5★: the header must read the former. */
const BEST_NAMED = {
  rating: 4, text: 'Sycamore Gap', withheld: false, within: '45 min', spoken: 'best Sycamore Gap, 4 stars, within 45 min',
};
/** What the stub publishes this test; reset in `beforeEach`. */
const published = {
  titleDate: null,
  best: BEST_NAMED,
};

/** What `MapView` does with the view's context, reduced to its observable parts. */
function StubPane() {
  const mapScreen = useMapScreen();
  const [inner, setInner] = useState(false);
  const innerRef = useRef(false);
  useEffect(() => { innerRef.current = inner; });
  useEffect(() => {
    mounts.count += 1;
    return () => { mounts.unmounts += 1; };
  }, []);
  useEffect(() => {
    mapScreen?.publishHeader({
      title: 'Tonight Sunset',
      titleDate: published.titleDate,
      verdictLabel: 'Worth it',
      best: published.best,
      confidence: 'HIGH',
    });
    mapScreen?.publishRoute({ date: TODAY, eventType: 'SUNSET', locationId: 5 });
  }, [mapScreen]);
  const publishEscape = mapScreen?.publishEscape;
  const closeInner = () => {
    if (!innerRef.current) return false;
    setInner(false);
    return true;
  };
  useEffect(() => { publishEscape?.(closeInner); }, [publishEscape]);
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      className="wf-map-tab"
      data-testid="map-pane-stub"
      tabIndex={-1}
      onKeyDown={(event) => { if (event.key === 'Escape' && closeInner()) markEscapeAnswered(event.nativeEvent); }}
    >
      <button type="button" data-testid="inner-open" onClick={() => setInner(true)}>open inner</button>
      {inner && <div data-testid="inner-layer">inner</div>}
      {mapScreen?.windowSlot && createPortal(
        <button type="button" data-testid="stub-window-control">window</button>,
        mapScreen.windowSlot,
      )}
      {/* The phone's origin buttons ride the window control's pull-down: handed to the pane as `originSlot`. */}
      <div data-testid="stub-origin-slot">{mapScreen?.originSlot}</div>
    </div>
  );
}

let browser;
const view = () => screen.getByTestId('map-screen');
const viewIsOpen = () => !screen.getByTestId('map-screen').hasAttribute('hidden');
/** The opener a test presses: any element the view can return focus to (a card, a button), standing in for a door. */
const door = () => screen.getByTestId('test-door');
const layers = () => __inspectForTests().layers;
const hash = () => browser.win.location.hash;

function mount({
  width = 1280, props = {}, ctx = {},
} = {}) {
  installViewport(width);
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(shellCtx({ ...matrixCtx(), ...ctx }));
  const onOpenMapTab = vi.fn();
  const onFindOnMap = vi.fn();
  const base = {
    onOpenSettings: vi.fn(),
    onSignOut: vi.fn(),
    locations: [{ id: 11, name: 'Whitby' }],
    mapPane: <StubPane />,
    onOpenMapTab,
    onFindOnMap,
    forecastDates: [TODAY],
    registerOpenMap: registerMapDoor,
    ...props,
  };
  const ui = (next = {}) => (
    <>
      <button type="button" data-testid="test-door" onClick={() => openMapView()}>door</button>
      <AskProvider>
        <WindowFirstShell {...base} {...next} />
      </AskProvider>
    </>
  );
  const rendered = render(ui());
  return { ...rendered, onOpenMapTab, onFindOnMap, rerenderShell: (next) => rendered.rerender(ui(next)) };
}

async function openView() {
  await act(async () => { fireEvent.click(door()); });
  await browser.settle();
}

beforeEach(() => {
  getReady.mockResolvedValue(readyResponse());
  getAskSettings.mockResolvedValue(settings());
  fetchAreaDirectory.mockResolvedValue([]);
  fetchAreaOutlook.mockResolvedValue({ outlook: [] });
  browser = installBackBrowser();
  mounts.count = 0;
  mounts.unmounts = 0;
  seen.search = null;
  published.titleDate = null;
  published.best = BEST_NAMED;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetViewport();
  uninstallBackBrowser();
  document.documentElement.style.overflow = '';
  document.querySelectorAll('[data-test-foreign]').forEach((node) => node.remove());
});

describe('there is no Map button', () => {
  it('draws no Map button in the masthead, and no tab list for one to sit beside', () => {
    mount();
    expect(screen.queryByTestId('window-first-tab-map')).toBeNull();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('button', { name: /^◍?\s*Map$/ })).toBeNull();
  });

  it('opens nothing when the shell has no map pane: a door onto no map is withheld upstream and does nothing here', () => {
    mount({ props: { mapPane: null } });
    openMapView();
    expect(screen.queryByTestId('map-screen')).toBeNull();
  });
});

describe('opening the view', () => {
  it('mounts the pane only on the first open, and the view is a labelled region, not a dialog', async () => {
    mount();
    expect(screen.queryByTestId('map-screen')).toBeNull();
    expect(mounts.count).toBe(0);

    await openView();

    expect(mounts.count).toBe(1);
    expect(view().getAttribute('role')).toBe('region');
    expect(view().hasAttribute('hidden')).toBe(false);
    const labelledBy = view().getAttribute('aria-labelledby');
    expect(document.getElementById(labelledBy)).toBe(screen.getByTestId('map-screen-title'));
    expect(view().hasAttribute('aria-modal')).toBe(false);
  });

  it('has no [aria-modal] on or above the map pane while nothing is stacked', async () => {
    mount();
    await openView();
    const pane = screen.getByTestId('map-pane-stub');
    for (let node = pane; node; node = node.parentElement) {
      expect(node.hasAttribute('aria-modal'), node.tagName).toBe(false);
    }
    expect(document.querySelectorAll('[aria-modal="true"]')).toHaveLength(0);
  });

  it('makes the screen and masthead column inert, never the view, the dock column or the body', async () => {
    mount();
    expect(screen.getByTestId('window-first-shell-col').hasAttribute('inert')).toBe(false);
    await openView();
    expect(screen.getByTestId('window-first-shell-col').hasAttribute('inert')).toBe(true);
    expect(view().closest('[inert]')).toBeNull();
    expect(document.body.hasAttribute('inert')).toBe(false);
  });

  it('is rendered inside the shell root, never portalled', async () => {
    mount();
    await openView();
    expect(screen.getByTestId('window-first-shell').contains(view())).toBe(true);
  });

  it('says "no clear pick" in the muted class for a withheld best, with no star', async () => {
    published.best = {
      rating: null, text: 'no clear pick', withheld: true, within: null, spoken: 'Best, no clear pick: the top rating here is well above the places around it',
    };
    mount();
    await openView();
    const best = screen.getByTestId('map-screen-best');
    expect(best).toHaveTextContent('best: no clear pick');
    expect(best).not.toHaveTextContent('★');
    expect(best).toHaveClass('wf-map-screen-best-withheld');
  });

  it('states no best fact when none is published, and no reach clause without a tier (Lite)', async () => {
    published.best = null;
    mount();
    await openView();
    expect(screen.queryByTestId('map-screen-best')).toBeNull();
  });

  it('a Lite reader\'s best names their own sub-region place with no reach clause', async () => {
    published.best = {
      rating: 3, text: 'Bamburgh', withheld: false, within: null, spoken: 'best Bamburgh, 3 stars',
    };
    mount();
    await openView();
    expect(screen.getByTestId('map-screen-best').querySelector('[aria-hidden="true"]').textContent).toBe('best 3★ Bamburgh');
  });

  it('draws the best fact on a phone too', async () => {
    mount({ width: 375 });
    await openView();
    expect(screen.getByTestId('map-screen-best')).toHaveTextContent('best 4★ Sycamore Gap within 45 min');
  });

  it('puts initial focus on the title, which carries tabIndex -1', async () => {
    mount();
    await openView();
    const title = screen.getByTestId('map-screen-title');
    expect(title.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(title);
  });

  it('draws the date after a day word\'s title in the quieter weight, and nothing for a title that carries it (F5a)', async () => {
    published.titleDate = 'Wed 16';
    mount();
    await openView();
    expect(screen.getByTestId('map-screen-title')).toHaveTextContent('Tonight Sunset, Wed 16');
    expect(screen.getByTestId('map-screen-title-date')).toHaveTextContent('Wed 16');
    expect(screen.getByTestId('map-screen-title-date')).toHaveClass('wf-dn-date');
  });

  it('draws no date beside a title that already names it', async () => {
    mount();
    await openView();
    expect(screen.queryByTestId('map-screen-title-date')).toBeNull();
  });

  it('draws the served header fields and portals the one window control into the header', async () => {
    mount();
    await openView();
    expect(screen.getByTestId('map-screen-title')).toHaveTextContent('Tonight Sunset');
    expect(screen.getByTestId('map-screen-verdict')).toHaveTextContent('Worth it');
    // The best fact is the best place within reach (4★, named), not the window's 5★.
    expect(screen.getByTestId('map-screen-best')).toHaveTextContent('best 4★ Sycamore Gap within 45 min');
    expect(screen.getByTestId('map-screen-best')).not.toHaveTextContent('5★');
    expect(screen.getByTestId('map-screen-best').querySelector('.sr-only')).toHaveTextContent('best Sycamore Gap, 4 stars');
    expect(screen.getByTestId('map-screen-confidence')).toHaveTextContent('high confidence');
    // The light left the header (Fell F5e): it heads the window menu, in the pull-down block.
    expect(screen.queryByTestId('map-screen-light-blue')).toBeNull();
    expect(screen.queryByTestId('map-screen-light-golden')).toBeNull();
    expect(screen.queryByTestId('map-screen-light-place')).toBeNull();
    // The facts are separated by a spoken comma (the gap is not heard).
    expect(screen.getByTestId('map-screen-verdict').querySelector('.sr-only')).toHaveTextContent(',');
    const slot = screen.getByTestId('map-screen-window-slot');
    expect(slot.contains(screen.getByTestId('stub-window-control'))).toBe(true);
    expect(screen.getAllByTestId('stub-window-control')).toHaveLength(1);
  });

  it('shows the origin chip and the Find button in the header', async () => {
    mount();
    await openView();
    expect(screen.getByTestId('map-screen-origin')).toHaveTextContent('Home · Newcastle');
    expect(screen.getByTestId('map-screen-find')).toHaveTextContent('Find');
  });

  it('locks the body scroll while open and restores it on close, never scrolling the page', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    mount();
    expect(document.documentElement.style.overflow).toBe('');
    await openView();
    expect(document.documentElement.style.overflow).toBe('hidden');
    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-close')); });
    expect(document.documentElement.style.overflow).toBe('');
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('keeps the pane mounted behind the hidden attribute when closed, and reopens without a remount', async () => {
    mount();
    await openView();
    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-close')); });
    await browser.settle();
    expect(view().hasAttribute('hidden')).toBe(true);
    expect(screen.getByTestId('window-first-shell-col').hasAttribute('inert')).toBe(false);
    expect(mounts.unmounts).toBe(0);

    await openView();
    expect(viewIsOpen()).toBe(true);
    expect(mounts.count).toBe(1);
  });

  it('closes the view when the map pane is withdrawn', async () => {
    const { rerenderShell } = mount();
    await openView();
    expect(viewIsOpen()).toBe(true);
    await act(async () => { rerenderShell({ mapPane: null }); });
    expect(screen.queryByTestId('map-screen')).toBeNull();
    expect(screen.getByTestId('window-first-shell-col').hasAttribute('inert')).toBe(false);
  });
});

describe('closing: focus returns to the door, Back is the same close', () => {
  it('the close button returns focus to the element that opened the view', async () => {
    mount();
    door().focus();
    await openView();
    expect(document.activeElement).toBe(screen.getByTestId('map-screen-title'));

    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-close')); });
    await browser.settle();

    expect(viewIsOpen()).toBe(false);
    expect(document.activeElement).toBe(door());
  });

  it('Back closes the view, returns focus, and leaves no layer', async () => {
    mount();
    door().focus();
    await openView();
    expect(layers()).toBe(1);

    await browser.back();

    expect(viewIsOpen()).toBe(false);
    expect(layers()).toBe(0);
    expect(document.activeElement).toBe(door());
  });

  it('falls back to This week\'s heading when the opener is no longer on screen', async () => {
    mount();
    await openView();
    // A fresh opener that is gone by the time the view closes.
    const gone = document.createElement('button');
    document.body.appendChild(gone);
    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-close')); });
    await browser.settle();
    gone.remove();
    expect(document.activeElement).toBe(screen.getByTestId('this-week-heading'));
  });

  it('a Glance card opens the view, and close returns focus to that same card', async () => {
    const { onOpenMapTab } = mount();
    const card = await screen.findByTestId('wf-heat-card-button');
    card.focus();
    await act(async () => { fireEvent.click(card); });
    await browser.settle();

    expect(onOpenMapTab).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      kind: 'event', date: TODAY, eventType: 'SUNSET', inPlace: false, limitMinutes: 45,
    }));
    expect(viewIsOpen()).toBe(true);
    // The screen never moved: it is still under the view.
    expect(screen.getByTestId('this-week-heading')).toBeInTheDocument();

    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-close')); });
    await browser.settle();
    expect(document.activeElement).toBe(card);
  });
});

describe('the layer url', () => {
  it('pushes one entry carrying the pane\'s route, and Back returns to the bare path', async () => {
    mount();
    await openView();
    expect(layers()).toBe(1);
    expect(browser.history.pushState).toHaveBeenCalledTimes(1);
    expect(hash()).toBe(`#map/${TODAY}/sunset/5`);

    await browser.back();
    expect(hash()).toBe('');
  });

  it('a Find stacked over the view inherits the address, and Back closes Find first, the view last', async () => {
    mount();
    await openView();
    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-find')); });
    await browser.settle();
    expect(screen.getByTestId('plan-search-panel')).toBeInTheDocument();
    expect(layers()).toBe(2);
    expect(hash()).toBe(`#map/${TODAY}/sunset/5`);

    await browser.back();
    expect(screen.queryByTestId('plan-search-panel')).toBeNull();
    expect(viewIsOpen()).toBe(true);
    expect(layers()).toBe(1);
    expect(hash()).toBe(`#map/${TODAY}/sunset/5`);

    await browser.back();
    expect(viewIsOpen()).toBe(false);
    expect(layers()).toBe(0);
  });

  it('adds no layer and pushes nothing when an open view is re-targeted', async () => {
    const { onOpenMapTab } = mount();
    await openView();
    const pushes = browser.history.pushState.mock.calls.length;

    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-find')); });
    await act(async () => { seen.search.onPickWindow(`${TODAY}:SUNSET`); });
    await browser.settle();

    expect(onOpenMapTab).toHaveBeenLastCalledWith(expect.objectContaining({ inPlace: true, date: TODAY }));
    expect(screen.queryByTestId('plan-search-panel')).toBeNull();
    expect(viewIsOpen()).toBe(true);
    expect(layers()).toBe(1);
    // Find's own entry was unwound and the view's kept: no extra entry was pushed for the view.
    expect(browser.history.pushState.mock.calls.length).toBe(pushes + 1);
  });
});

describe('Escape', () => {
  it('closes the view from the header when nothing is open inside it', async () => {
    mount();
    await openView();
    await act(async () => { fireEvent.keyDown(screen.getByTestId('map-screen-close'), { key: 'Escape' }); });
    await browser.settle();
    expect(viewIsOpen()).toBe(false);
  });

  it('closes an inner layer first, from the header and from the pane, and the view on the next press', async () => {
    mount();
    await openView();
    fireEvent.click(screen.getByTestId('inner-open'));
    expect(screen.getByTestId('inner-layer')).toBeInTheDocument();

    // Pressed on the header: the pane's own handler never hears it, the view runs the ladder.
    await act(async () => { fireEvent.keyDown(screen.getByTestId('map-screen-close'), { key: 'Escape' }); });
    expect(screen.queryByTestId('inner-layer')).toBeNull();
    expect(viewIsOpen()).toBe(true);

    fireEvent.click(screen.getByTestId('inner-open'));
    // Pressed on the pane: it answers, and the view does not answer the same press.
    await act(async () => { fireEvent.keyDown(screen.getByTestId('inner-open'), { key: 'Escape' }); });
    expect(screen.queryByTestId('inner-layer')).toBeNull();
    expect(viewIsOpen()).toBe(true);

    await act(async () => { fireEvent.keyDown(screen.getByTestId('inner-open'), { key: 'Escape' }); });
    await browser.settle();
    expect(viewIsOpen()).toBe(false);
  });

  it('stands down for a dialog over the pane', async () => {
    mount();
    await openView();
    const foreign = document.createElement('div');
    foreign.setAttribute('role', 'dialog');
    foreign.setAttribute('aria-modal', 'true');
    foreign.setAttribute('data-test-foreign', '');
    document.body.appendChild(foreign);
    await act(async () => { fireEvent.keyDown(screen.getByTestId('map-screen-close'), { key: 'Escape' }); });
    expect(viewIsOpen()).toBe(true);
  });

  it('ignores other keys, and a press already handled', async () => {
    mount();
    await openView();
    await act(async () => { fireEvent.keyDown(screen.getByTestId('map-screen-close'), { key: 'a' }); });
    expect(viewIsOpen()).toBe(true);
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    event.preventDefault();
    await act(async () => { screen.getByTestId('map-screen-close').dispatchEvent(event); });
    expect(viewIsOpen()).toBe(true);
  });
});

describe('the scrim', () => {
  it('closes the view when nothing is stacked over it', async () => {
    mount();
    await openView();
    await act(async () => {
      fireEvent.pointerDown(screen.getByTestId('map-screen-scrim'));
      fireEvent.click(screen.getByTestId('map-screen-scrim'));
    });
    await browser.settle();
    expect(viewIsOpen()).toBe(false);
  });

  it('does not close on the pointer going down: a touch would hand the same tap to what is under the view', async () => {
    mount();
    await openView();
    await act(async () => { fireEvent.pointerDown(screen.getByTestId('map-screen-scrim')); });
    expect(viewIsOpen()).toBe(true);
  });

  it('does not close on a click that did not begin on the scrim', async () => {
    mount();
    await openView();
    await act(async () => {
      fireEvent.pointerDown(screen.getByTestId('inner-open'));
      fireEvent.click(screen.getByTestId('map-screen-scrim'));
    });
    expect(viewIsOpen()).toBe(true);
  });

  it('forgets a scrim press once the pointer goes down anywhere else', async () => {
    mount();
    await openView();
    await act(async () => {
      fireEvent.pointerDown(screen.getByTestId('map-screen-scrim'));
      fireEvent.pointerDown(screen.getByTestId('inner-open'));
      fireEvent.click(screen.getByTestId('map-screen-scrim'));
    });
    expect(viewIsOpen()).toBe(true);
  });

  it('leaves the view when Find stands over it', async () => {
    mount();
    await openView();
    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-find')); });
    await act(async () => {
      fireEvent.pointerDown(screen.getByTestId('map-screen-scrim'));
      fireEvent.click(screen.getByTestId('map-screen-scrim'));
    });
    expect(viewIsOpen()).toBe(true);
  });
});

describe('the load-time route', () => {
  const route = (extra = {}) => ({
    date: TODAY, eventType: 'SUNSET', locationId: 11, ...extra,
  });

  it('opens the view on the named window and place, activation-gated: the first gesture pushes the entry', async () => {
    const handled = vi.fn();
    const { onOpenMapTab } = mount({ props: { loadMapRoute: route(), onLoadMapRouteHandled: handled } });
    await act(async () => {});

    expect(viewIsOpen()).toBe(true);
    expect(onOpenMapTab).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'location', locationName: 'Whitby', date: TODAY, eventType: 'SUNSET', inPlace: false,
    }));
    expect(handled).toHaveBeenCalledTimes(1);
    // No gesture yet: no entry, no address, Back is the browser's.
    expect(layers()).toBe(0);
    expect(browser.history.pushState).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(document.body); });
    await browser.settle();
    expect(layers()).toBe(1);
    expect(browser.history.pushState).toHaveBeenCalledTimes(1);
    expect(hash()).toMatch(/^#map\/2026-10-05\/sunset/);
  });

  it('opens the window with no place for an unknown or disabled place id', async () => {
    const { onOpenMapTab } = mount({ props: { loadMapRoute: route({ locationId: 999 }) } });
    await act(async () => {});
    expect(viewIsOpen()).toBe(true);
    const door = onOpenMapTab.mock.calls[0][0];
    expect(door.kind).toBe('event');
    expect(door).not.toHaveProperty('locationName');
    expect(screen.queryByTestId('screen-note')).toBeNull();
  });

  it('opens on the map\'s own window with a note for a window that has passed, and the note dismisses', async () => {
    const { onOpenMapTab } = mount({ props: { loadMapRoute: route({ date: '2026-10-04', eventType: 'SUNRISE' }) } });
    await act(async () => {});
    expect(viewIsOpen()).toBe(true);
    expect(onOpenMapTab).not.toHaveBeenCalled();
    expect(screen.getByTestId('screen-note')).toHaveTextContent('That sunrise has passed');
    screen.getByTestId('screen-note-dismiss').focus();
    await act(async () => { fireEvent.click(screen.getByTestId('screen-note-dismiss')); });
    expect(screen.queryByTestId('screen-note')).toBeNull();
    // The ✕ went with the note: focus is on the view's title, never <body>.
    expect(document.activeElement).toBe(screen.getByTestId('map-screen-title'));
  });

  it('says "Not forecast yet" for a future date the forecast does not cover', async () => {
    mount({ props: { loadMapRoute: route({ date: '2026-10-12', eventType: 'SUNRISE' }) } });
    await act(async () => {});
    expect(screen.getByTestId('screen-note')).toHaveTextContent('Not forecast yet');
  });

  it('judges today\'s window that no longer has a card as passed', async () => {
    mount({ props: { loadMapRoute: route({ eventType: 'SUNRISE' }) } });
    await act(async () => {});
    expect(screen.getByTestId('screen-note')).toHaveTextContent('That sunrise has passed');
  });

  it('waits for the briefing and for the forecast dates before judging the window', async () => {
    const { rerenderShell } = mount({ props: { forecastDates: null, loadMapRoute: route() } });
    await act(async () => {});
    expect(screen.queryByTestId('map-screen')).toBeNull();
    await act(async () => { rerenderShell({ forecastDates: [TODAY] }); });
    expect(viewIsOpen()).toBe(true);
  });

  it('opens on the bare #map route with no window, and acts once', async () => {
    const handled = vi.fn();
    const { onOpenMapTab, rerenderShell } = mount({
      props: { loadMapRoute: { date: null, eventType: null, locationId: null }, onLoadMapRouteHandled: handled },
    });
    await act(async () => {});
    expect(viewIsOpen()).toBe(true);
    expect(onOpenMapTab).not.toHaveBeenCalled();
    await act(async () => { rerenderShell({ forecastDates: [TODAY, '2026-10-06'] }); });
    expect(handled).toHaveBeenCalledTimes(1);
  });

  it('the device landing preference opens the view, but only until the reader acts', async () => {
    mount({ props: { loadMapRoute: { preferred: true } } });
    await act(async () => {});
    expect(viewIsOpen()).toBe(true);
  });

  it('honours an address even after the reader has acted (a request, not a preference)', async () => {
    const { rerenderShell } = mount({ props: { mapPane: null, loadMapRoute: route() } });
    await act(async () => { fireEvent.pointerDown(screen.getByTestId('window-first-shell')); });
    await act(async () => { rerenderShell({ mapPane: <StubPane /> }); });
    expect(viewIsOpen()).toBe(true);
  });
});

describe('the registered opener (the aurora banner, outside the shell)', () => {
  it('registers open and close with App and withdraws them on unmount', async () => {
    const register = vi.fn();
    const { unmount } = mount({ props: { registerOpenMap: register } });
    const doors = register.mock.calls[0][0];
    await act(async () => { doors.open({}); });
    await browser.settle();
    expect(viewIsOpen()).toBe(true);
    await act(async () => { doors.close({ restoreFocus: false }); });
    await browser.settle();
    expect(viewIsOpen()).toBe(false);
    unmount();
    expect(register).toHaveBeenLastCalledWith(null);
  });

  it('a plain open hands the map no door of its own (the caller already did)', async () => {
    const register = vi.fn();
    const { onOpenMapTab } = mount({ props: { registerOpenMap: register } });
    await act(async () => { register.mock.calls[0][0].open({}); });
    expect(onOpenMapTab).not.toHaveBeenCalled();
  });

  it('registers the doors once, however often the shell renders (split plan W7b)', async () => {
    const register = vi.fn();
    const shell = mount({ props: { registerOpenMap: register } });
    await act(async () => { shell.rerenderShell({ onFindOnMap: vi.fn() }); });
    await act(async () => { shell.rerenderShell({ onOpenMapTab: vi.fn() }); });
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('warms the stacked chunks when the registered open shows the view (split plan W7b)', async () => {
    const register = vi.fn();
    mount({ props: { registerOpenMap: register } });
    const warm = vi.spyOn(shellChunks, 'warmStackedChunks').mockImplementation(() => {});
    await act(async () => { register.mock.calls[0][0].open({}); });
    expect(warm).toHaveBeenCalledTimes(1);
  });

  it('warms nothing when the registered open has no map pane to show (split plan W7b)', async () => {
    const register = vi.fn();
    mount({ props: { registerOpenMap: register, mapPane: null } });
    const warm = vi.spyOn(shellChunks, 'warmStackedChunks').mockImplementation(() => {});
    await act(async () => { register.mock.calls[0][0].open({}); });
    expect(warm).not.toHaveBeenCalled();
  });
});

describe('Find in both contexts', () => {
  it('on the screen it is the screen context; in the view it is the map context', async () => {
    mount();
    await act(async () => { fireEvent.click(screen.getByTestId('window-first-search')); });
    expect(seen.search.context).toBe('screen');
    await act(async () => { fireEvent.keyDown(document, { key: 'k', metaKey: true }); });
    await openView();
    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-find')); });
    expect(seen.search.context).toBe('map');
  });

  it('on the map a place, area and region pick stay in the view: no sheet, no origin move', async () => {
    const setOrigin = vi.fn();
    const { onFindOnMap } = mount({ ctx: { setOrigin } });
    await openView();
    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-find')); });
    await act(async () => { seen.search.onPickLocation({ id: 11, name: 'Whitby' }); });
    expect(onFindOnMap).toHaveBeenLastCalledWith({ kind: 'location', id: 11, name: 'Whitby' });
    await act(async () => { seen.search.onPickRegion({ name: 'North York Moors & Coast' }); });
    expect(onFindOnMap).toHaveBeenLastCalledWith({ kind: 'region', name: 'North York Moors & Coast' });
    await act(async () => { seen.search.onPickArea({ id: 3, name: 'Moors', locationIds: [11] }); });
    expect(onFindOnMap).toHaveBeenLastCalledWith({
      kind: 'area', id: 3, name: 'Moors', ids: [11],
    });
    expect(setOrigin).not.toHaveBeenCalled();
    expect(screen.queryByTestId('location-sheet')).toBeNull();
    expect(viewIsOpen()).toBe(true);
  });

  it('on the screen a window pick closes Find and opens the view, with Find\'s entry unwound for the view\'s', async () => {
    const { onOpenMapTab } = mount();
    await act(async () => { fireEvent.click(screen.getByTestId('window-first-search')); });
    await browser.settle();
    expect(layers()).toBe(1);

    await act(async () => { seen.search.onPickWindow(`${TODAY}:SUNSET`); });
    await browser.settle();

    expect(screen.queryByTestId('plan-search-panel')).toBeNull();
    expect(onOpenMapTab).toHaveBeenCalledWith(expect.objectContaining({ kind: 'event', inPlace: false }));
    expect(viewIsOpen()).toBe(true);
    // One entry, the view's: Find's was taken over in the same commit.
    expect(layers()).toBe(1);
  });

  it('⌘K works with the view open, from the header', async () => {
    mount();
    await openView();
    await act(async () => { fireEvent.keyDown(document, { key: 'k', metaKey: true }); });
    expect(screen.getByTestId('plan-search-panel')).toBeInTheDocument();
    expect(seen.search.context).toBe('map');
  });
});

describe('Ask with the view open', () => {
  it('on a tablet the Ask field is in the header and not in the masthead', async () => {
    mount({ width: 800 });
    await screen.findByTestId('ask-field');
    expect(screen.getByTestId('window-first-masthead').contains(screen.getByTestId('ask-field'))).toBe(true);

    await openView();

    const fields = screen.getAllByTestId('ask-field');
    expect(fields).toHaveLength(1);
    expect(screen.getByTestId('map-screen-header').contains(fields[0])).toBe(true);
    expect(screen.getByTestId('window-first-masthead').contains(fields[0])).toBe(false);
  });

  it('on a phone the Ask bar is withdrawn while the view is open and returns when it closes', async () => {
    mount({ width: 390 });
    await screen.findByTestId('ask-bar');
    await openView();
    expect(screen.queryByTestId('ask-bar')).toBeNull();
    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-close')); });
    await browser.settle();
    expect(await screen.findByTestId('ask-bar')).toBeInTheDocument();
  });

  it('on a desktop the Ask field opens the dock, which stays interactive beside the view', async () => {
    mount({ width: 1280 });
    const field = await screen.findByTestId('ask-field');
    await openView();
    const headerField = screen.getAllByTestId('ask-field')[0];
    expect(screen.getByTestId('map-screen-header').contains(headerField)).toBe(true);
    expect(field.isConnected && screen.getByTestId('window-first-masthead').contains(field)).toBe(false);

    await act(async () => { fireEvent.click(headerField); });
    const dock = await screen.findByTestId('ask-dock');
    expect(dock.closest('[inert]')).toBeNull();
    expect(viewIsOpen()).toBe(true);
    expect(view().closest('[inert]')).toBeNull();
    expect(screen.getByTestId('window-first-shell-col').hasAttribute('inert')).toBe(true);
  });

  it('/ opens the dock with the view open', async () => {
    mount({ width: 1280 });
    await screen.findByTestId('ask-field');
    await openView();
    await act(async () => { fireEvent.keyDown(document.body, { key: '/' }); });
    expect(await screen.findByTestId('ask-dock')).toBeInTheDocument();
  });
});

describe('openMap request shapes (the plan\'s window and focus arguments)', () => {
  const doors = async (props = {}) => {
    const register = vi.fn();
    const view = mount({ props: { registerOpenMap: register, ...props } });
    return { ...view, open: (request) => act(async () => { register.mock.calls[0][0].open(request); }) };
  };
  const win = { date: TODAY, eventType: 'SUNSET' };

  it('a window alone is the event door, and opens the view', async () => {
    const { open, onOpenMapTab } = await doors();
    await open({ window: win });
    expect(onOpenMapTab).toHaveBeenLastCalledWith(expect.objectContaining({
      kind: 'event', date: TODAY, eventType: 'SUNSET', inPlace: false,
    }));
    expect(viewIsOpen()).toBe(true);
  });

  it('a place by id is resolved against the roster and sent as the location door, and seeds the address', async () => {
    const { open, onOpenMapTab } = await doors();
    await open({ window: win, focus: { kind: 'location', id: 11 } });
    expect(onOpenMapTab).toHaveBeenLastCalledWith(expect.objectContaining({
      kind: 'location', locationName: 'Whitby', date: TODAY, eventType: 'SUNSET',
    }));
    await browser.settle();
    expect(hash()).toMatch(/^#map\/2026-10-05\/sunset/);
  });

  it('a region focus is the region door', async () => {
    const { open, onOpenMapTab } = await doors();
    await open({ window: win, focus: { kind: 'region', name: 'North York Moors & Coast' } });
    expect(onOpenMapTab).toHaveBeenLastCalledWith(expect.objectContaining({
      kind: 'region', region: 'North York Moors & Coast', date: TODAY, eventType: 'SUNSET',
    }));
  });

  it('an aurora focus is the aurora door, named for its night', async () => {
    const { open, onOpenMapTab } = await doors();
    await open({ window: { date: TODAY, eventType: 'AURORA' }, focus: { kind: 'aurora' } });
    expect(onOpenMapTab).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'aurora', date: TODAY }));
  });

  it('a names focus carries its spots as a plain door', async () => {
    const { open, onOpenMapTab } = await doors();
    await open({ window: win, focus: { kind: 'names', focusNames: ['Whitby'] } });
    expect(onOpenMapTab).toHaveBeenLastCalledWith(expect.objectContaining({
      date: TODAY, targetType: 'SUNSET', focusNames: ['Whitby'], region: null,
    }));
    expect(onOpenMapTab.mock.calls.at(-1)[0]).not.toHaveProperty('kind');
  });

  it('with no map door to hand the request to (nothing to map), the view still opens and the layers close', async () => {
    const { open } = await doors({ onOpenMapTab: undefined });
    await open({ window: win });
    expect(viewIsOpen()).toBe(true);
  });

  it('the dock\'s context label names the map while the view is open', async () => {
    mount({ width: 1280 });
    await screen.findByTestId('ask-field');
    await openView();
    await act(async () => { fireEvent.click(screen.getAllByTestId('ask-field')[0]); });
    expect(await screen.findByTestId('ask-dock-context')).toHaveTextContent('on Map');
  });
});

describe('review round 1: focus, the address and the origin', () => {
  const selectedTab = () => screen.getByTestId('this-week-heading');

  it('✕ after a load-time open puts focus on the selected tab, never on the hidden title', async () => {
    mount({ props: { loadMapRoute: { date: TODAY, eventType: 'SUNSET', locationId: 11 } } });
    await act(async () => {});
    expect(viewIsOpen()).toBe(true);

    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-close')); });
    await browser.settle();

    expect(viewIsOpen()).toBe(false);
    expect(document.activeElement).toBe(selectedTab());
    expect(document.activeElement).not.toBe(screen.getByTestId('map-screen-title'));
  });

  it('✕ after the registered opener (the aurora banner\'s door) also lands on the selected tab', async () => {
    const register = vi.fn();
    mount({ props: { registerOpenMap: register } });
    await act(async () => { register.mock.calls[0][0].open({}); });
    await browser.settle();
    expect(viewIsOpen()).toBe(true);

    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-close')); });
    await browser.settle();

    expect(document.activeElement).toBe(selectedTab());
  });

  it('Escape and Back put focus on the selected tab too when the opener left no element behind', async () => {
    mount({ props: { loadMapRoute: { date: TODAY, eventType: 'SUNSET', locationId: null } } });
    await act(async () => {});
    await act(async () => { fireEvent.click(document.body); });
    await browser.settle();
    await browser.back();
    expect(viewIsOpen()).toBe(false);
    expect(document.activeElement).toBe(selectedTab());
  });

  it('the callout\'s "Open in Plan" takes the #map address down, with the view alone', async () => {
    const { rerenderShell } = mount();
    await openView();
    expect(hash()).toMatch(/^#map\//);

    await act(async () => {
      rerenderShell({ locationSheetHandoff: { id: 11, name: 'Whitby', regionName: null, inPlan: true, nonce: 1 } });
    });
    await browser.settle();

    expect(viewIsOpen()).toBe(false);
    expect(hash()).toBe('');
  });

  it('...and with Find already stacked over the view', async () => {
    const { rerenderShell } = mount();
    await openView();
    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-find')); });
    await browser.settle();
    expect(layers()).toBe(2);

    await act(async () => {
      rerenderShell({ locationSheetHandoff: { id: 11, name: 'Whitby', regionName: null, inPlan: true, nonce: 1 } });
    });
    await browser.settle();

    expect(viewIsOpen()).toBe(false);
    expect(hash()).toBe('');
  });

  it('an inPlan handoff with the view CLOSED does not leave a skip that costs the next ✕ its focus return', async () => {
    const { rerenderShell } = mount();
    await act(async () => {
      rerenderShell({ locationSheetHandoff: { id: 11, name: 'Whitby', regionName: null, inPlan: true, nonce: 1 } });
    });
    await browser.settle();
    expect(screen.queryByTestId('map-screen')).toBeNull();

    door().focus();
    await openView();
    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-close')); });
    await browser.settle();

    expect(document.activeElement).toBe(door());
  });

  it('reopening through the Map door writes the pane\'s current route, not a bare or stale address', async () => {
    mount();
    await openView();
    expect(hash()).toBe(`#map/${TODAY}/sunset/5`);
    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-close')); });
    await browser.settle();
    expect(hash()).toBe('');

    await openView();

    expect(hash()).toBe(`#map/${TODAY}/sunset/5`);
  });

  it('a night\'s address reopens the night: the aurora and astro doors, not a solar window', async () => {
    const aurora = mount({ props: { loadMapRoute: { date: TODAY, eventType: 'AURORA', locationId: null } } });
    await act(async () => {});
    expect(aurora.onOpenMapTab).toHaveBeenCalledWith(expect.objectContaining({ kind: 'aurora', date: TODAY }));
    cleanup();
    const astro = mount({ props: { loadMapRoute: { date: TODAY, eventType: 'ASTRO', locationId: null } } });
    await act(async () => {});
    expect(astro.onOpenMapTab).toHaveBeenCalledWith(expect.objectContaining({ kind: 'astro', date: TODAY }));
    expect(viewIsOpen()).toBe(true);
  });

  it('a night dated YESTERDAY opens its door with no "passed" note (the running night in the small hours)', async () => {
    const { onOpenMapTab } = mount({
      props: { loadMapRoute: { date: '2026-10-04', eventType: 'AURORA', locationId: null } },
    });
    await act(async () => {});
    expect(onOpenMapTab).toHaveBeenCalledWith(expect.objectContaining({ kind: 'aurora', date: '2026-10-04' }));
    expect(screen.queryByTestId('screen-note')).toBeNull();
  });

  it('a night from two days ago is passed: the map\'s own window, with the note', async () => {
    const { onOpenMapTab } = mount({
      props: { loadMapRoute: { date: '2026-10-03', eventType: 'AURORA', locationId: null } },
    });
    await act(async () => {});
    expect(onOpenMapTab).not.toHaveBeenCalled();
    expect(screen.getByTestId('screen-note')).toHaveTextContent('That aurora has passed');
  });

  it('a night round-trips: open it, read the address it wrote, and the route reopens the same night door', async () => {
    const register = vi.fn();
    const first = mount({ props: { registerOpenMap: register } });
    await act(async () => {
      register.mock.calls[0][0].open({ window: { date: TODAY, eventType: 'ASTRO' }, focus: { kind: 'astro' } });
    });
    await browser.settle();
    expect(hash()).toMatch(new RegExp(`^#map/${TODAY}/(night|sunset)`));
    expect(first.onOpenMapTab).toHaveBeenCalledWith(expect.objectContaining({ kind: 'astro', date: TODAY }));
    cleanup();

    const route = parseMapRoute(`#map/${TODAY}/night`);
    const again = mount({ props: { loadMapRoute: route } });
    await act(async () => {});
    expect(again.onOpenMapTab).toHaveBeenCalledWith(expect.objectContaining({ kind: 'astro', date: TODAY }));
  });

  it('reports no screen at all when the shell goes away with the view open, so the page behind never stays inert', async () => {
    const onScreenChange = vi.fn();
    const { unmount } = mount({ props: { onScreenChange } });
    await openView();
    expect(onScreenChange).toHaveBeenLastCalledWith('map');

    unmount();

    expect(onScreenChange).toHaveBeenLastCalledWith(null);
  });

  it('a re-render with a new onScreenChange does not report null while the shell is still mounted', async () => {
    const first = vi.fn();
    const { rerenderShell } = mount({ props: { onScreenChange: first } });
    await openView();
    const second = vi.fn();
    await act(async () => { rerenderShell({ onScreenChange: second }); });
    expect(first).not.toHaveBeenCalledWith(null);
    expect(second).not.toHaveBeenCalledWith(null);
  });

  it('an away origin can be undone from the view\'s header, and focus lands on the title, not <body>', async () => {
    const setOrigin = vi.fn();
    mount({ ctx: { origin: { id: 'lakes', name: 'Lake District', baseName: 'Keswick' }, setOrigin } });
    await openView();

    expect(screen.getByTestId('map-screen-origin')).toHaveTextContent('From Keswick');
    const home = screen.getByTestId('map-screen-origin-home');
    expect(home).toHaveAccessibleName('Plan from home again');
    await act(async () => { fireEvent.click(home); });

    expect(setOrigin).toHaveBeenCalledExactlyOnceWith(null);
    expect(document.activeElement).toBe(screen.getByTestId('map-screen-title'));
  });

  it('draws no ⌂ at home', async () => {
    mount();
    await openView();
    expect(screen.queryByTestId('map-screen-origin-home')).toBeNull();
  });
});

describe('the header on a phone (PT2)', () => {
  const tabbable = () => Array.from(view().querySelectorAll(
    'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
  )).filter((node) => !node.hasAttribute('disabled') && !node.closest('[data-testid="map-pane-stub"]'));

  it('has no tools row, and the title block and the action group share row 1', async () => {
    mount({ width: 390 });
    await openView();
    expect(view().querySelector('.wf-map-screen-tools')).toBeNull();
    const actions = screen.getByTestId('map-screen-actions');
    expect(actions.contains(screen.getByTestId('map-screen-find'))).toBe(true);
    expect(actions.contains(screen.getByTestId('map-screen-close'))).toBe(true);
    expect(screen.getByTestId('map-screen-header').children).toHaveLength(3);
  });

  it('tabs title, Find, close, then the window control; the origin is not in the header (it rides the pull-down)', async () => {
    mount({ width: 390 });
    await openView();
    const order = tabbable().map((node) => node.getAttribute('data-testid'));
    expect(order).toEqual(['map-screen-find', 'map-screen-close', 'stub-window-control']);
    const origin = screen.getByTestId('map-screen-origin');
    expect(screen.getByTestId('map-screen-header').contains(origin)).toBe(false);
    expect(screen.getByTestId('stub-origin-slot').contains(origin)).toBe(true);
  });

  it('draws the origin as a named quiet button that opens Find', async () => {
    mount({ width: 390 });
    await openView();
    const origin = screen.getByTestId('map-screen-origin');
    expect(origin.tagName).toBe('BUTTON');
    expect(origin).toHaveAccessibleName('Plan from: Home, Newcastle. Change');
    expect(origin).toHaveTextContent('from Home');
    expect(screen.getByTestId('map-screen-find')).toHaveAccessibleName('Find');
    expect(screen.getByTestId('map-screen-find')).toHaveAttribute('aria-keyshortcuts', 'Meta+K Control+K');
    expect(screen.queryByTestId('plan-search-panel')).toBeNull();
    await act(async () => { fireEvent.click(origin); });
    expect(screen.getByTestId('plan-search-panel')).toBeInTheDocument();
  });

  it('names an away origin, and hands its home button on beside it', async () => {
    const setOrigin = vi.fn();
    mount({
      width: 390,
      ctx: { origin: { id: 'lakes', name: 'Lake District', baseName: 'Keswick' }, setOrigin },
    });
    await openView();
    expect(screen.getByTestId('map-screen-origin')).toHaveAccessibleName('Plan from: Keswick. Change');
    expect(screen.getByTestId('map-screen-origin')).toHaveTextContent('from Keswick');
    expect(tabbable().map((node) => node.getAttribute('data-testid')))
      .toEqual(['map-screen-find', 'map-screen-close', 'stub-window-control']);
    // The origin and its home button are handed on together, for the pull-down.
    expect([...screen.getByTestId('stub-origin-slot').querySelectorAll('button')].map((node) => node.dataset.testid))
      .toEqual(['map-screen-origin', 'map-screen-origin-home']);
    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-origin-home')); });
    expect(setOrigin).toHaveBeenCalledExactlyOnceWith(null);
    expect(document.activeElement).toBe(screen.getByTestId('map-screen-title'));
  });

  it('draws no Ask field in the header on a phone (the peek sheet owns Ask)', async () => {
    mount({ width: 390 });
    await openView();
    expect(screen.getByTestId('map-screen-header').querySelector('.wf-askf')).toBeNull();
  });

  it('leaves a tablet exactly as it was: the tools row, the text chip and the Find word', async () => {
    mount({ width: 800 });
    await openView();
    expect(view().querySelector('.wf-map-screen-tools')).not.toBeNull();
    expect(screen.queryByTestId('map-screen-actions')).toBeNull();
    expect(screen.getByTestId('map-screen-origin').tagName).toBe('SPAN');
    expect(screen.getByTestId('map-screen-find')).toHaveTextContent('Find');
  });
});

// W7a (shell-app-split-plan.md): the map view's state moved into `useMapViewState`. These pin what the move must keep.
import { waitFor } from '@testing-library/react';
import * as mapMotion from '../utils/mapMotion.js';
import * as shellChunks from '../components/shell/shellChunks.js';

describe('the map view state, as the shell wires it (split plan W7a)', () => {
  const WHITBY_ID = 11;
  const handOff = (shell, inPlan) => act(async () => {
    shell.rerenderShell({
      locationSheetHandoff: {
        id: WHITBY_ID, name: 'Whitby', regionName: null, inPlan, nonce: 1,
      },
    });
  });
  const sheetOpen = () => screen.queryByRole('dialog', { name: /the next \d+ windows?/ });
  /** Opens the view from the door, then a location sheet over it (the callout's peek route). */
  async function mountWithSheetOverView() {
    const shell = mount();
    door().focus();
    await openView();
    await handOff(shell, false);
    await screen.findByRole('dialog', { name: /the next \d+ windows?/ });
    await browser.settle();
    return shell;
  }
  const enabledAskField = () => waitFor(() => expect(screen.getAllByTestId('ask-field')[0]).toBeEnabled());
  const OPS_PANE = <div data-testid="operations-stub">ops</div>;
  /** An Operations pane that takes focus to its heading when it mounts, in a passive effect, as the real screen does. */
  function FocusingOperationsPane() {
    const title = useRef(null);
    useEffect(() => { title.current.focus(); }, []);
    return <h2 ref={title} tabIndex={-1} data-testid="operations-title">Operations</h2>;
  }

  afterEach(() => { vi.unstubAllGlobals(); });

  describe('a location sheet over the view', () => {
    it('is a second layer, with the view still open behind it', async () => {
      await mountWithSheetOverView();
      expect(sheetOpen()).toBeInTheDocument();
      expect(viewIsOpen()).toBe(true);
      expect(layers()).toBe(2);
    });

    it('leaves the view\'s url on the address', async () => {
      await mountWithSheetOverView();
      expect(hash()).toBe(`#map/${TODAY}/sunset/5`);
    });

    it('is closed first by Back', async () => {
      await mountWithSheetOverView();
      await browser.back();
      expect(sheetOpen()).toBeNull();
      expect(viewIsOpen()).toBe(true);
    });

    it('leaves one layer and the url after Back closes it', async () => {
      await mountWithSheetOverView();
      await browser.back();
      expect(layers()).toBe(1);
      expect(hash()).toBe(`#map/${TODAY}/sunset/5`);
    });

    it('hands focus back to the view\'s title when Back closes it', async () => {
      await mountWithSheetOverView();
      await browser.back();
      expect(document.activeElement).toBe(screen.getByTestId('map-screen-title'));
    });

    it('lets the second Back close the view', async () => {
      await mountWithSheetOverView();
      await browser.back();
      await browser.back();
      expect(viewIsOpen()).toBe(false);
    });

    it('leaves no layer after the second Back', async () => {
      await mountWithSheetOverView();
      await browser.back();
      await browser.back();
      expect(layers()).toBe(0);
    });

    it('clears the url after the second Back', async () => {
      await mountWithSheetOverView();
      await browser.back();
      await browser.back();
      expect(hash()).toBe('');
    });

    it('returns focus to the door after the second Back', async () => {
      await mountWithSheetOverView();
      await browser.back();
      await browser.back();
      expect(document.activeElement).toBe(door());
    });
  });

  describe('Operations and the view', () => {
    it('gives the screen back its interaction when the pane is withdrawn', async () => {
      const shell = mount();
      await openView();
      await act(async () => { shell.rerenderShell({ mapPane: null }); });
      await browser.settle();
      expect(screen.getByTestId('window-first-shell-col').hasAttribute('inert')).toBe(false);
    });

    it('lets the view go when Operations opens over it', async () => {
      const shell = mount();
      await openView();
      await act(async () => { shell.rerenderShell({ operationsOpen: true, operationsPane: OPS_PANE }); });
      await browser.settle();
      expect(viewIsOpen()).toBe(false);
    });

    it('keeps the view open under an Operations pane that is not showing', async () => {
      const shell = mount();
      await openView();
      await act(async () => { shell.rerenderShell({ operationsOpen: false, operationsPane: OPS_PANE }); });
      expect(viewIsOpen()).toBe(true);
    });

    it('keeps the view open when the address names Operations but no pane was handed over', async () => {
      const shell = mount();
      await openView();
      await act(async () => { shell.rerenderShell({ operationsOpen: true, operationsPane: null }); });
      expect(viewIsOpen()).toBe(true);
    });

    it('puts focus on the Operations heading when Operations opens over the view', async () => {
      const shell = mount();
      door().focus();
      await openView();
      await act(async () => {
        shell.rerenderShell({ operationsOpen: true, operationsPane: <FocusingOperationsPane /> });
      });
      await browser.settle();
      expect(document.activeElement).toHaveAttribute('data-testid', 'operations-title');
    });

    it('returns focus to the ☰ menu button when Operations closes', async () => {
      const shell = mount();
      await act(async () => { shell.rerenderShell({ operationsOpen: true, operationsPane: <FocusingOperationsPane /> }); });
      await act(async () => { shell.rerenderShell({ operationsOpen: false, operationsPane: <FocusingOperationsPane /> }); });
      expect(document.activeElement).toBe(screen.getByTestId('masthead-menu-button'));
    });
  });

  describe('the note and the pane latch', () => {
    it('clears the note when the view closes', async () => {
      mount({
        props: {
          loadMapRoute: { date: '2026-10-04', eventType: 'SUNRISE', locationId: WHITBY_ID },
          onLoadMapRouteHandled: vi.fn(),
        },
      });
      await act(async () => {});
      expect(screen.getByTestId('screen-note')).toBeInTheDocument();
      await act(async () => { fireEvent.click(screen.getByTestId('map-screen-close')); });
      await browser.settle();
      expect(screen.queryByTestId('screen-note')).toBeNull();
    });

    it('keeps the pane mounted once the view has closed', async () => {
      mount();
      await openView();
      await browser.back();
      expect(screen.getByTestId('map-pane-stub')).toBeInTheDocument();
    });
  });

  describe('the screen\'s focus targets, as the shell hands them on', () => {
    /** Opens the Ask dock, focuses its field, then opens Find: the dock goes inert under focus and is rescued. */
    async function rescueDockWith(findTestId, fieldIndex) {
      await enabledAskField();
      await act(async () => { fireEvent.click(screen.getAllByTestId('ask-field')[fieldIndex]); });
      await screen.findByTestId('ask-dock');
      act(() => { screen.getByTestId('ask-input').focus(); });
      await act(async () => { fireEvent.click(screen.getByTestId(findTestId)); });
      await browser.settle();
    }

    it('rescues the Ask dock onto the view\'s title while the view is open', async () => {
      mount();
      await openView();
      await rescueDockWith('map-screen-find', 0);
      expect(document.activeElement).toBe(screen.getByTestId('map-screen-title'));
    });

    it('rescues the Ask dock onto This week\'s heading while the view is closed', async () => {
      mount();
      await rescueDockWith('window-first-search', 0);
      expect(document.activeElement).toBe(screen.getByTestId('this-week-heading'));
    });

    it('lands on This week\'s heading when a sheet the callout opened over the screen closes', async () => {
      const shell = mount();
      await openView();
      await handOff(shell, true);
      const sheet = await screen.findByRole('dialog', { name: /the next \d+ windows?/ });
      await browser.settle();
      // The shell and the sheet each move focus in an animation frame, the shell's asked for first. Back before those
      // have run leaves focus on the hidden view's title (jsdom does not blur it) and leaks a frame into the next test.
      await waitFor(() => expect(sheet).toHaveFocus());
      await browser.back();
      expect(document.activeElement).toBe(screen.getByTestId('this-week-heading'));
    });

    it('asks for focus on This week\'s heading in the frame after Open in Plan takes the view down', async () => {
      // A frame an earlier test left pending would focus this test's heading early, and the `focus` counted below
      // would then never fire. Let any such frame run before anything is mounted.
      await new Promise((resolve) => { requestAnimationFrame(resolve); });
      vi.stubGlobal('requestAnimationFrame', (callback) => { callback(); return 0; });
      const shell = mount();
      await openView();
      const onFocus = vi.fn();
      screen.getByTestId('this-week-heading').addEventListener('focus', onFocus);
      await handOff(shell, true);
      expect(onFocus).toHaveBeenCalledTimes(1);
    });

    it('moves no focus to the door when Open in Plan takes the view down', async () => {
      vi.stubGlobal('requestAnimationFrame', () => 0);
      const shell = mount();
      door().focus();
      await openView();
      await handOff(shell, true);
      await browser.settle();
      expect(door()).not.toHaveFocus();
    });
  });

  describe('after a morph', () => {
    /** Presses the door with the transition held: returns its request, so the test runs `update` and `onDone`. */
    async function pressDoorHeld() {
      const held = {};
      vi.spyOn(mapMotion, 'openWithMotion').mockImplementationOnce((request) => { held.request = request; });
      mount();
      await act(async () => { fireEvent.click(door()); });
      return held;
    }

    it('puts focus on the view\'s title when nothing holds it', async () => {
      const held = await pressDoorHeld();
      act(() => { held.request.update(); });
      act(() => { document.activeElement.blur(); });
      act(() => { held.request.onDone(); });
      expect(document.activeElement).toBe(screen.getByTestId('map-screen-title'));
    });

    it('leaves focus where it is when the view is not open', async () => {
      const held = await pressDoorHeld();
      act(() => { held.request.onDone(); });
      expect(document.activeElement).toBe(document.body);
    });
  });
});

describe('the load-time route, as the shell hands it on (split plan W7c)', () => {
  const ROUTE = { date: TODAY, eventType: 'SUNSET', locationId: 11 };
  const ctxWith = (extra) => vi.spyOn(briefingContext, 'useWindowFirstBriefing')
    .mockReturnValue(shellCtx({ ...matrixCtx(), ...extra }));

  it('reports the route handled only once the map pane arrives', async () => {
    const handled = vi.fn();
    const { rerenderShell } = mount({ props: { mapPane: null, loadMapRoute: ROUTE, onLoadMapRouteHandled: handled } });
    await act(async () => {});
    expect(handled).not.toHaveBeenCalled();
    await act(async () => { rerenderShell({ mapPane: <StubPane /> }); });
    expect(handled).toHaveBeenCalledTimes(1);
  });

  it('waits for the briefing to load before opening the view', async () => {
    const handled = vi.fn();
    const { rerenderShell } = mount({
      ctx: { loading: true }, props: { loadMapRoute: ROUTE, onLoadMapRouteHandled: handled },
    });
    await act(async () => {});
    expect(handled).not.toHaveBeenCalled();
    expect(screen.queryByTestId('map-screen')).toBeNull();
    ctxWith({ loading: false });
    await act(async () => { rerenderShell({}); });
    expect(handled).toHaveBeenCalledTimes(1);
  });

  it('opens the view for an address that arrives after the shell has mounted', async () => {
    const handled = vi.fn();
    const { rerenderShell } = mount({ props: { onLoadMapRouteHandled: handled } });
    await act(async () => {});
    expect(screen.queryByTestId('map-screen')).toBeNull();
    await act(async () => { rerenderShell({ loadMapRoute: ROUTE }); });
    expect(viewIsOpen()).toBe(true);
    expect(handled).toHaveBeenCalledTimes(1);
  });

  it('does not reopen the view after the reader closes it, when the roster changes', async () => {
    const { onOpenMapTab, rerenderShell } = mount({ props: { loadMapRoute: ROUTE } });
    await act(async () => {});
    await act(async () => { fireEvent.click(screen.getByTestId('map-screen-close')); });
    await browser.settle();
    expect(viewIsOpen()).toBe(false);
    await act(async () => { rerenderShell({ locations: [{ id: 11, name: 'Whitby' }, { id: 12, name: 'Staithes' }] }); });
    expect(viewIsOpen()).toBe(false);
    expect(onOpenMapTab).toHaveBeenCalledTimes(1);
  });

  it('leaves no layer when Back closes the view after the first gesture pushed its entry', async () => {
    mount({ props: { loadMapRoute: ROUTE } });
    await act(async () => {});
    expect(layers()).toBe(0);
    await act(async () => { fireEvent.click(document.body); });
    await browser.settle();
    expect(layers()).toBe(1);
    await browser.back();
    expect(viewIsOpen()).toBe(false);
    expect(layers()).toBe(0);
  });

  it('reports the route handled while Operations holds the page, and draws no map view', async () => {
    const handled = vi.fn();
    mount({
      props: {
        loadMapRoute: ROUTE,
        onLoadMapRouteHandled: handled,
        operationsOpen: true,
        operationsPane: <div data-testid="operations-stub">ops</div>,
      },
    });
    await act(async () => {});
    expect(handled).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('map-screen')).toBeNull();
    expect(screen.getByTestId('operations-stub')).toBeInTheDocument();
  });
});

// W8 (shell-app-split-plan.md): the header's Find, origin and phone origin button moved out of the shell. These pin
// what the move must keep, at both widths, through the real shell and the real `MapScreen`.
import { within } from '@testing-library/react';

describe('the view header\'s Find and origin, as the shell hands them on (split plan W8)', () => {
  const AWAY = { id: 'lakes', name: 'Lake District', baseName: 'Keswick' };
  const NO_BASE = { id: 'home', name: 'Home' };
  const PHONE_ICON = 'inline-flex h-11 w-11 flex-none items-center justify-center rounded-ctl border border-edge bg-surface';
  const find = () => within(view()).getByRole('button', { name: 'Find' });
  const homeButton = () => screen.getByRole('button', { name: 'Plan from home again' });
  const chip = () => screen.getByTestId('map-screen-origin');
  const phoneOrigin = (name) => screen.getByRole('button', { name });
  /** Mounts with an away origin, puts focus on the ⌂ button, presses it and returns the `setOrigin` spy's focus log. */
  async function pressHome({ width = 1280, setOrigin = vi.fn() } = {}) {
    mount({ width, ctx: { origin: AWAY, setOrigin } });
    await openView();
    homeButton().focus();
    await act(async () => { fireEvent.click(homeButton()); });
  }
  /** What has focus at the moment the home button clears the origin. */
  async function focusSeenByClear(width) {
    const seenFocus = [];
    await pressHome({ width, setOrigin: vi.fn(() => { seenFocus.push(document.activeElement); }) });
    return seenFocus;
  }

  describe('at 1280', () => {
    it('draws Find with the glyph and the word', async () => {
      mount();
      await openView();
      expect(find().textContent).toBe('⌕ Find');
    });

    it('draws Find in the pane button style', async () => {
      mount();
      await openView();
      expect(find()).toHaveClass('wf-map-screen-btn', 'tabular-nums');
    });

    it('names the Find shortcut on the button', async () => {
      mount();
      await openView();
      expect(find()).toHaveAttribute('aria-keyshortcuts', 'Meta+K Control+K');
    });

    it('names the home place in the chip, with the drive-time clause', async () => {
      mount();
      await openView();
      expect(chip().textContent).toBe('Home · Newcastle · drive times from here');
    });

    it('hides the drive-time clause below the md breakpoint', async () => {
      mount();
      await openView();
      expect(within(chip()).getByText('· drive times from here')).toHaveClass('hidden', 'md:inline');
    });

    it('names an away origin in the chip, with the drive-time clause', async () => {
      mount({ ctx: { origin: AWAY } });
      await openView();
      expect(chip().textContent).toBe('From Keswick · drive times from here');
    });

    it('draws the chip as an inert span that opens nothing', async () => {
      mount();
      await openView();
      await act(async () => { fireEvent.click(chip()); });
      expect(screen.queryByTestId('plan-search-panel')).toBeNull();
    });

    it('draws the away home button as the glyph alone', async () => {
      mount({ ctx: { origin: AWAY } });
      await openView();
      expect(homeButton().textContent).toBe('⌂');
    });

    it('draws the away home button in the pane button style', async () => {
      mount({ ctx: { origin: AWAY } });
      await openView();
      expect(homeButton()).toHaveAttribute('class', 'wf-map-screen-btn tabular-nums');
    });

    it('hides the home glyph from a screen reader', async () => {
      mount({ ctx: { origin: AWAY } });
      await openView();
      expect(homeButton().firstElementChild).toHaveAttribute('aria-hidden', 'true');
    });

    it('draws no chip with no home place and no origin', async () => {
      mount({ ctx: { homePlace: null } });
      await openView();
      expect(screen.queryByTestId('map-screen-origin')).toBeNull();
    });

    it('draws no home button with no home place and no origin', async () => {
      mount({ ctx: { homePlace: null } });
      await openView();
      expect(screen.queryByRole('button', { name: 'Plan from home again' })).toBeNull();
    });

    it('names an away origin in the chip when there is no home place', async () => {
      mount({ ctx: { homePlace: null, origin: AWAY } });
      await openView();
      expect(chip().textContent).toBe('From Keswick · drive times from here');
    });

    it('names the home place in the chip for an origin that carries no base name', async () => {
      mount({ ctx: { origin: NO_BASE } });
      await openView();
      expect(chip().textContent).toBe('Home · Newcastle · drive times from here');
    });

    it('draws no home button for an origin that carries no base name', async () => {
      mount({ ctx: { origin: NO_BASE } });
      await openView();
      expect(screen.queryByRole('button', { name: 'Plan from home again' })).toBeNull();
    });

    it('focuses the title before it clears the origin', async () => {
      expect(await focusSeenByClear(1280)).toEqual([screen.getByTestId('map-screen-title')]);
    });

    it('focuses the title without scrolling the page', async () => {
      mount({ ctx: { origin: AWAY, setOrigin: vi.fn() } });
      await openView();
      const focus = vi.spyOn(screen.getByTestId('map-screen-title'), 'focus');
      await act(async () => { fireEvent.click(homeButton()); });
      expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
    });

    it('throws nothing when the roster gives no way to clear the origin', async () => {
      const errors = [];
      const onError = (event) => { errors.push(event.message); event.preventDefault(); };
      window.addEventListener('error', onError);
      try {
        await pressHome({ setOrigin: null });
      } finally {
        window.removeEventListener('error', onError);
      }
      expect(errors).toEqual([]);
    });

    it('still focuses the title when the roster gives no way to clear the origin', async () => {
      await pressHome({ setOrigin: null });
      expect(document.activeElement).toBe(screen.getByTestId('map-screen-title'));
    });
  });

  describe('at 390', () => {
    it('draws Find as the glyph alone', async () => {
      mount({ width: 390 });
      await openView();
      expect(find().textContent).toBe('⌕');
    });

    it('draws Find in the 44px icon style', async () => {
      mount({ width: 390 });
      await openView();
      expect(find()).toHaveClass(...PHONE_ICON.split(' '));
    });

    it('opens Find from the icon button', async () => {
      mount({ width: 390 });
      await openView();
      await act(async () => { fireEvent.click(find()); });
      expect(screen.getByTestId('plan-search-panel')).toBeInTheDocument();
    });

    it('draws the away home button as a 44px icon button', async () => {
      mount({ width: 390, ctx: { origin: AWAY } });
      await openView();
      expect(homeButton()).toHaveClass(...PHONE_ICON.split(' '));
    });

    it('draws one origin element, the quiet button, with no chip beside it', async () => {
      mount({ width: 390 });
      await openView();
      expect(screen.getAllByTestId('map-screen-origin')).toHaveLength(1);
    });

    it('ends the origin button with a caret', async () => {
      mount({ width: 390 });
      await openView();
      expect(phoneOrigin('Plan from: Home, Newcastle. Change').lastElementChild).toHaveClass('wf-caret', 'flex-none');
    });

    it('truncates the origin button\'s label', async () => {
      mount({ width: 390 });
      await openView();
      expect(phoneOrigin('Plan from: Home, Newcastle. Change').firstElementChild).toHaveClass('truncate');
    });

    it('limits the origin button to 170px', async () => {
      mount({ width: 390 });
      await openView();
      expect(phoneOrigin('Plan from: Home, Newcastle. Change')).toHaveClass('max-w-[170px]');
    });

    it('draws no origin button with no home place and no origin', async () => {
      mount({ width: 390, ctx: { homePlace: null } });
      await openView();
      expect(screen.queryByTestId('map-screen-origin')).toBeNull();
    });

    it('draws no home button with no home place and no origin', async () => {
      mount({ width: 390, ctx: { homePlace: null } });
      await openView();
      expect(screen.queryByRole('button', { name: 'Plan from home again' })).toBeNull();
    });

    it('names an away origin on the button when there is no home place', async () => {
      mount({ width: 390, ctx: { homePlace: null, origin: AWAY } });
      await openView();
      expect(phoneOrigin('Plan from: Keswick. Change')).toBeInTheDocument();
    });

    it('names the home place on the button for an origin that carries no base name', async () => {
      mount({ width: 390, ctx: { origin: NO_BASE } });
      await openView();
      expect(phoneOrigin('Plan from: Home, Newcastle. Change')).toBeInTheDocument();
    });

    it('reads "from Home" on the button for an origin that carries no base name', async () => {
      mount({ width: 390, ctx: { origin: NO_BASE } });
      await openView();
      expect(phoneOrigin('Plan from: Home, Newcastle. Change')).toHaveTextContent(/^from Home$/);
    });

    it('focuses the title before it clears the origin', async () => {
      expect(await focusSeenByClear(390)).toEqual([screen.getByTestId('map-screen-title')]);
    });
  });
});
