/**
 * The Map tab's warning chips and their popover (weather-warnings-plan.md section 18).
 *
 * <p>What breaks if these fail: two warnings merge into one chip or lose their order; a chip stops saying the severity
 * and type; the popover cannot be closed, or two stand open; a tap on the bare map both closes it and deselects; a tap
 * under a foreign modal closes it; "+N more" hides a warning that would have fitted; a stale or empty feed reads as an
 * all-clear; or a warning shows on a night or past window.
 */
import React, { useState } from 'react';
import PropTypes from 'prop-types';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';

vi.mock('../api/warningsApi.js', () => ({ getWarnings: vi.fn() }));

import { getWarnings } from '../api/warningsApi.js';
import { WarningsProvider, WARNINGS_POLL_MS } from '../context/WarningsContext.jsx';
import MapWarningChips, { MapWarningStale } from '../components/map/MapWarningChips.jsx';
import { ATTRIBUTION, METOFFICE_URL, response, warning } from './warningsFixture.js';
import { installViewport, resetViewport } from './askViewport.js';

const DATE = '2026-06-15';
const EVENT = {
  kind: 'solar', eventType: 'SUNSET', date: DATE, past: false,
};
const LOCATIONS = [{
  id: 7,
  name: 'Tynemouth',
  forecastsByDate: new Map([[DATE, { sunset: { solarEventTime: `${DATE}T20:10:00` } }]]),
}];
const span = { validFrom: `${DATE}T00:00:00Z`, validTo: `${DATE}T23:59:00Z` };
const YELLOW = warning({ warningId: 'y', weatherTypes: ['WIND'], ...span });
const RED = warning({
  warningId: 'r', level: 'RED', weatherTypes: ['RAIN'], updated: true, ...span,
});
const REGIONS = [
  {
    id: 1, name: 'Northumberland', placeCount: 9, totalPlaces: 40,
  },
  {
    id: 2, name: 'Tyne & Wear', placeCount: 4, totalPlaces: 12,
  },
];
const WHERE = warning({
  warningId: 'wh', weatherTypes: ['WIND'], regions: REGIONS, locationIds: [7], ...span,
});
const toggles = [];

/** The Map's part: it holds the one open warning. */
function Harness({ initial = null, onClose: closed, ...props }) {
  const [openId, setOpenId] = useState(initial);
  return (
    <div className="wf-map-tab" data-testid="map-container">
      <div className="leaflet-container" data-testid="ground">
        <button type="button" data-testid="place-label">Place</button>
        <div className="leaflet-control-container">
          <button type="button" data-testid="zoom">+</button>
        </div>
      </div>
      <button type="button" data-testid="other-chrome">Filters</button>
      <MapWarningChips
        event={EVENT}
        locations={LOCATIONS}
        openId={openId}
        onToggle={(id, opener) => { toggles.push([id, opener]); setOpenId((was) => (was === id ? null : id)); }}
        onClose={() => { closed?.(); setOpenId(null); }}
        {...props}
      />
      <MapWarningStale event={props.event ?? EVENT} locations={LOCATIONS} />
    </div>
  );
}

Harness.propTypes = { initial: PropTypes.string, onClose: PropTypes.func, event: PropTypes.object };

async function mount(served, props = {}) {
  getWarnings.mockResolvedValue(served);
  let view;
  await act(async () => {
    view = render(
      <WarningsProvider>
        <Harness {...props} />
      </WarningsProvider>,
    );
  });
  return view;
}

const chips = () => screen.queryAllByTestId('map-warning-chip');
const popover = () => screen.queryByTestId('map-warning-region');

beforeEach(() => {
  toggles.length = 0;
  getWarnings.mockReset();
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date(`${DATE}T10:00:00Z`));
});
afterEach(() => { vi.useRealTimers(); resetViewport(); });

describe('warning chips', () => {
  it('draws one chip per warning in served order, never a merged one', async () => {
    await mount(response([YELLOW, RED]));
    expect(chips()).toHaveLength(2);
    expect(chips().map((c) => within(c).getByTestId('warning-chip').dataset.level)).toEqual(['RED', 'YELLOW']);
    expect(chips()[0]).toHaveTextContent('Red warning of rain');
    expect(chips()[1]).toHaveTextContent('Yellow warning of wind');
    expect(screen.queryByText(/2 warnings/i)).toBeNull();
    expect(screen.getByRole('group', { name: 'Met Office weather warnings' })).toBeInTheDocument();
  });

  it('says the severity, the type and the UK-time validity in the chip and its name', async () => {
    const a = warning({
      warningId: 'a', weatherTypes: ['ICE'], validFrom: `${DATE}T03:00:00Z`, validTo: `${DATE}T21:00:00Z`,
    });
    await mount(response([a]));
    expect(screen.getByTestId('map-warning-validity')).toHaveTextContent('Mon 04:00–22:00');
    expect(chips()[0]).toHaveAccessibleName('Yellow warning of ice, valid Mon 04:00–22:00 UK time');
  });

  it('on a phone prints the short chip words and keeps the severity in the name', async () => {
    installViewport(390);
    await mount(response([RED]));
    expect(within(chips()[0]).getByTestId('warning-chip').querySelector('[aria-hidden="true"]'))
      .toHaveTextContent(/^Warning: rain$/);
    expect(chips()[0]).toHaveAccessibleName(/^Warning: rain, red, Updated, valid /);
  });

  it('is a button with a caret, never holding a link', async () => {
    await mount(response([YELLOW]));
    const [chip] = chips();
    expect(chip.tagName).toBe('BUTTON');
    expect(chip).toHaveAttribute('type', 'button');
    expect(chip).toHaveAttribute('aria-expanded', 'false');
    expect(chip).not.toHaveAttribute('aria-controls');
    expect(chip.querySelector('a')).toBeNull();
    expect(chip.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('draws no standing panel: no popover, no Where row, no footer until a chip is tapped', async () => {
    await mount(response([WHERE]), { onToggleLens: vi.fn() });
    expect(popover()).toBeNull();
    expect(screen.queryByTestId('map-warning-where')).toBeNull();
    expect(screen.queryByTestId('warning-footer')).toBeNull();
    expect(screen.queryByTestId('wf-map-warnings')).toBeNull();
  });

  it.each([
    ['a night', { ...EVENT, kind: 'astro' }],
    ['High water', { ...EVENT, kind: 'hw' }],
    ['a past window', { ...EVENT, past: true }],
    ['no window', null],
  ])('draws nothing for %s, even on a stale feed', async (_n, event) => {
    await mount(response([YELLOW], { stale: true }), { event: event ?? { kind: 'none' } });
    expect(chips()).toHaveLength(0);
    expect(screen.queryByTestId('warning-stale')).toBeNull();
  });

  it('draws nothing when the feature is off, and never an all-clear for a window with no warning', async () => {
    await mount(response([YELLOW], { enabled: false, stale: true }));
    expect(chips()).toHaveLength(0);
    expect(screen.queryByText(/no warnings|all clear/i)).toBeNull();
  });

  it('lets a withdrawn warning go at the next poll', async () => {
    await mount(response([YELLOW]), { initial: 'y' });
    expect(popover()).toBeInTheDocument();
    getWarnings.mockResolvedValue(response([]));
    await act(async () => { await vi.advanceTimersByTimeAsync(WARNINGS_POLL_MS + 1000); });
    expect(chips()).toHaveLength(0);
    expect(popover()).toBeNull();
  });
});

describe('the popover', () => {
  it('opens under its chip, one at a time, named by aria-controls, and closes on the chip again', async () => {
    await mount(response([YELLOW, RED]));
    const [redChip, yellowChip] = chips();
    fireEvent.click(redChip);
    const region = popover();
    expect(redChip).toHaveAttribute('aria-expanded', 'true');
    expect(redChip).toHaveAttribute('aria-controls', region.id);
    expect(redChip.nextElementSibling).toBe(region);
    expect(region).toHaveAttribute('role', 'region');
    expect(region).toHaveAccessibleName(/Red warning of rain, in full/);
    expect(region).toHaveAttribute('data-map-obstacle', 'box');
    fireEvent.click(yellowChip);
    expect(screen.getAllByTestId('map-warning-region')).toHaveLength(1);
    expect(redChip).toHaveAttribute('aria-expanded', 'false');
    expect(toggles.at(-1)[1]).toBe(yellowChip);
    fireEvent.click(yellowChip);
    expect(popover()).toBeNull();
  });

  it('holds the full warning: validity, issued and updated, text, the two links and this warning\'s credit', async () => {
    const full = warning({
      warningId: 'f',
      weatherTypes: ['SNOW'],
      headline: 'Snow headline',
      whatToExpect: ['Roads will be icy'],
      updated: true,
      updateDescription: 'Extended south.',
      issuedAt: '2026-06-14T10:12:00Z',
      modifiedAt: '2026-06-14T15:30:00Z',
      attribution: 'Own line 2026',
      ...span,
    });
    await mount(response([full]), { initial: 'f' });
    const region = popover();
    expect(within(region).getByTestId('map-warning-full-validity')).toHaveTextContent(/\(UK time\)/);
    expect(within(region).getAllByTestId('map-warning-issued').map((n) => n.textContent)).toEqual([
      'Issued Sun 14 Jun, 11:12 (UK time)',
      'Updated Sun 14 Jun, 16:30 (UK time)',
    ]);
    expect(region).toHaveTextContent('Extended south.');
    expect(region).toHaveTextContent('Snow headline');
    expect(region).toHaveTextContent('Roads will be icy');
    expect(within(region).queryByTestId('warning-chip')).toBeNull();
    expect(within(region).getByTestId('map-warning-source-link')).toHaveAttribute('href', METOFFICE_URL);
    expect(within(region).getByTestId('map-warning-advice-link'))
      .toHaveAttribute('href', 'https://www.metoffice.gov.uk/weather/warnings-and-advice/seasonal-advice');
    expect(within(region).getByTestId('warning-attribution')).toHaveTextContent('Own line 2026');
  });

  it('falls back to the response\'s credit for a warning without one, and prints no Issued line without an instant', async () => {
    await mount(response([YELLOW]), { initial: 'y' });
    expect(within(popover()).getByTestId('warning-attribution')).toHaveTextContent(ATTRIBUTION);
    expect(screen.queryByTestId('map-warning-issued')).toBeNull();
  });

  it('opens with the Where row first: regions, count, hidden count and Show on map', async () => {
    const onToggleLens = vi.fn();
    await mount(response([WHERE]), {
      initial: 'wh', onToggleLens, lensWarningId: 'wh', hiddenById: new Map([['wh', 5]]),
    });
    const where = screen.getByTestId('map-warning-where');
    expect(popover().firstElementChild).toBe(where);
    expect(screen.getByTestId('map-warning-regions')).toHaveTextContent('Northumberland, Tyne & Wear');
    expect(screen.getByTestId('map-warning-where-count')).toHaveTextContent('1 place · 5 hidden');
    expect(where).toHaveTextContent('1 place, 5 hidden by your filters');
    expect(where).toHaveTextContent('Yellow warning of wind covers 9 of its 40 places in Northumberland.');
    const toggle = screen.getByTestId('map-warning-where-toggle');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(toggle).toHaveAccessibleName('Show on map, Yellow warning of wind');
    fireEvent.click(toggle);
    expect(onToggleLens).toHaveBeenCalledWith('wh');
    // The lens leaves the popover open.
    expect(popover()).toBeInTheDocument();
  });

  it('draws no toggle unless one is handed down, and no Where row for a warning covering no place', async () => {
    await mount(response([WHERE]), { initial: 'wh' });
    expect(screen.queryByTestId('map-warning-where-toggle')).toBeNull();
    getWarnings.mockResolvedValue(response([{ ...WHERE, locationIds: [], regions: [] }]));
    await act(async () => { await vi.advanceTimersByTimeAsync(WARNINGS_POLL_MS + 1000); });
    expect(screen.queryByTestId('map-warning-where')).toBeNull();
  });

  it('names the open place and hands "Pick out these N places" the warning', async () => {
    const onPickPlaces = vi.fn();
    await mount(response([WHERE]), { initial: 'wh', openPlaceId: 7, onPickPlaces });
    expect(within(popover()).getByTestId('window-warning-includes')).toHaveTextContent('Includes Tynemouth (open now).');
    fireEvent.click(within(popover()).getByRole('button', { name: /Pick out/ }));
    expect(onPickPlaces).toHaveBeenCalledWith('wh', null);
  });
});

describe('closing on a tap elsewhere', () => {
  const opened = async (props) => {
    const onClose = vi.fn();
    await mount(response([YELLOW]), { initial: 'y', onClose, ...props });
    return onClose;
  };

  it.each([
    ['a place label', 'place-label'],
    ['other chrome', 'other-chrome'],
  ])('closes on %s', async (_n, testId) => {
    const onClose = await opened();
    fireEvent.click(screen.getByTestId(testId));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(popover()).toBeNull();
  });

  it('leaves a click on bare map to the ground-click controller, and the zoom control alone', async () => {
    const onClose = await opened();
    fireEvent.click(screen.getByTestId('ground'));
    fireEvent.click(screen.getByTestId('zoom'));
    expect(onClose).not.toHaveBeenCalled();
    expect(popover()).toBeInTheDocument();
  });

  it('stays open for a press inside it', async () => {
    const onClose = await opened();
    fireEvent.mouseDown(popover());
    fireEvent.click(popover());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on a press outside the map frame', async () => {
    const onClose = await opened();
    fireEvent.mouseDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('never closes for a press under a foreign modal', async () => {
    const onClose = await opened();
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    fireEvent.mouseDown(document.body);
    fireEvent.click(screen.getByTestId('other-chrome'));
    modal.remove();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('"+N more"', () => {
  const MANY = ['a', 'b', 'c', 'd', 'e'].map((id, i) => warning({
    warningId: id, weatherTypes: ['WIND'], ...span, validFrom: `${DATE}T0${i}:00:00Z`,
  }));
  /** jsdom has no layout: put each chip `perLine` to a line. */
  function lines(perLine) {
    return vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function top() {
      const all = [...(this.parentElement?.querySelectorAll('.wf-warnchip') ?? [])];
      return Math.floor(all.indexOf(this) / perLine) * 30;
    });
  }
  afterEach(() => { vi.restoreAllMocks(); });

  it('draws every chip while they take two lines', async () => {
    lines(3);
    await mount(response(MANY));
    expect(chips()).toHaveLength(5);
    expect(screen.queryByTestId('map-warning-more')).toBeNull();
  });

  it('keeps three chips once they would take a third line, and shows the rest in place, focusing the first of them', async () => {
    lines(2);
    await mount(response(MANY));
    expect(chips()).toHaveLength(3);
    const more = screen.getByTestId('map-warning-more');
    expect(more).toHaveTextContent('+2 more warnings');
    fireEvent.click(more);
    expect(chips()).toHaveLength(5);
    expect(screen.queryByTestId('map-warning-more')).toBeNull();
    expect(chips()[3]).toHaveFocus();
  });

  it('keeps two on a phone, and never collapses the open warning\'s chip', async () => {
    installViewport(390);
    lines(1);
    await mount(response(MANY), { initial: 'd' });
    expect(chips().map((c) => c.dataset.warningChip)).toEqual(['a', 'b', 'd']);
    expect(screen.getByTestId('map-warning-more')).toHaveTextContent('+2 more warnings');
  });
});

describe('the stale line', () => {
  it('is one small line under the chips while a warning shows', async () => {
    await mount(response([YELLOW], { stale: true, lastCheckedAt: `${DATE}T07:05:00Z` }));
    expect(screen.getByTestId('map-warning-stale-line'))
      .toHaveTextContent('Last checked 2 h ago. These may be out of date.');
    expect(screen.queryByTestId('warning-attribution')).toBeNull();
  });

  it('is the whole line, with the source, when no warning covers the window', async () => {
    await mount(response([], { stale: true, lastCheckedAt: '2026-06-14T09:05:00Z' }));
    expect(chips()).toHaveLength(0);
    const box = screen.getByTestId('wf-map-warnings');
    expect(within(box).getByTestId('warning-stale')).toHaveTextContent('Last checked 24 h ago.');
    expect(within(box).getByTestId('warning-source-link')).toHaveAttribute('href', METOFFICE_URL);
  });
});

describe('prop types', () => {
  it('names a wrongly typed openId and a wrongly typed field of the event row', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    PropTypes.resetWarningCache();
    PropTypes.checkPropTypes(MapWarningChips.propTypes, { openId: 5, event: { kind: 5 } }, 'prop', 'MapWarningChips');
    expect(spy.mock.calls.map((c) => c[0]).join(' ')).toMatch(/openId/);
    expect(spy.mock.calls.map((c) => c[0]).join(' ')).toMatch(/event\.kind/);
    spy.mockRestore();
  });
});

describe('the popover places itself', () => {
  const rect = (top, bottom) => ({
    top, bottom, left: 0, right: 400, width: 400, height: bottom - top,
  });
  let restore = [];
  /** jsdom has no layout: the few boxes the popover reads, and the parts it measures them from. */
  function layout({ panelTop = 200 } = {}) {
    const define = (name, get) => {
      const was = Object.getOwnPropertyDescriptor(HTMLElement.prototype, name);
      Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get });
      restore.push(() => {
        if (was) Object.defineProperty(HTMLElement.prototype, name, was);
        else delete HTMLElement.prototype[name];
      });
    };
    define('offsetParent', function holder() { return this.parentElement; });
    define('offsetLeft', () => 12);
    define('offsetWidth', () => 100);
    define('offsetHeight', () => 240);
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function box() {
      if (this.classList.contains('wf-map-tab')) return rect(0, 320);
      if (this.classList.contains('wf-warnpop')) return rect(panelTop, panelTop + 100);
      return rect(0, 40);
    });
    restore.push(() => spy.mockRestore());
  }
  afterEach(() => { restore.reverse().forEach((undo) => undo()); restore = []; vi.unstubAllGlobals(); });

  const pane = () => screen.getByTestId('map-container');

  it('measures when the chip and the popover mount together, as after a breakpoint crossing', async () => {
    layout({ panelTop: 40 });
    await mount(response([YELLOW]), { initial: 'y' });
    expect(popover().style.getPropertyValue('--wf-fit-room')).not.toBe('');
    expect(popover().style.left).toBe('12px');
  });

  it('measures again when its containing block grows, or the pane publishes a new figure', async () => {
    const seen = [];
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback) { this.callback = callback; }
      observe(node) { seen.push([node, this.callback]); }
      disconnect() { this.callback = () => {}; }
    });
    layout({ panelTop: 40 });
    await mount(response([YELLOW]), { initial: 'y' });
    const holder = popover().parentElement;
    const watched = seen.find(([node]) => node === holder);
    expect(watched).toBeDefined();
    const roomOf = () => popover().style.getPropertyValue('--wf-fit-room');
    expect(roomOf()).toBe('272px');
    // The credit's height arrives on the pane: less room, with nothing resized.
    await act(async () => { pane().style.setProperty('--wf-credit-h', '30px'); });
    expect(roomOf()).toBe('242px');
  });

  it('writes no floor where there is room', async () => {
    layout({ panelTop: 20 });
    await mount(response([YELLOW]), { initial: 'y' });
    expect(popover().style.maxHeight).toBe('');
    expect(popover().style.marginTop).toBe('');
  });

  it('on a short phone stands 240px, over the peek bar and up over the chips, its foot at the credit', async () => {
    installViewport(390, 320);
    layout({ panelTop: 200 });
    await mount(response([YELLOW]), { initial: 'y' });
    await act(async () => {
      pane().style.setProperty('--wf-credit-h', '30px');
      pane().style.setProperty('--psh', '104px');
    });
    // The credit's top is 290 (320 less 30): 240 of height from there ends 150 above the natural top.
    expect(popover().style.maxHeight).toBe('240px');
    expect(popover().style.marginTop).toBe('-150px');
    expect(popover().style.left).toBe('');
  });

  it('runs down to the credit without moving where that alone is enough', async () => {
    installViewport(390, 320);
    layout({ panelTop: 40 });
    await mount(response([YELLOW]), { initial: 'y' });
    await act(async () => { pane().style.setProperty('--psh', '74px'); });
    expect(popover().style.maxHeight).toBe('280px');
    expect(popover().style.marginTop).toBe('0px');
  });
});
