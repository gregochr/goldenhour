/**
 * The compact shape, the phone under 620px tall (docs/engineering/foldable-layout-plan.md §5).
 *
 * <p>What breaks if these fail: the short card goes back to showing topics and notes above the fold and loses its
 * buttons; the way into the full view disappears; a focus call aimed at the hidden window pill drops focus to the
 * page; or a menu stays open on a picker row that is no longer drawn.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, renderHook, screen,
} from '@testing-library/react';

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));

import MapCallout from '../components/map/MapCallout.jsx';
import { buildScoreIndex } from '../utils/locationSheet.js';
import { useMapSheetReleases } from '../hooks/useMapDialogs.js';
import { focusPill } from '../utils/focusPill.js';
import { setUpCallout } from './calloutMapKit.js';
import { installViewport, resetViewport } from './askViewport.js';

const TODAY = '2026-06-15';
const LOCATION = {
  id: 7, name: 'Bamburgh', lat: 55.6, lon: -1.7, regionName: 'North East', locationType: ['SEASCAPE'],
};
const EVENT = {
  id: `solar:${TODAY}:SUNSET`,
  kind: 'solar',
  eventType: 'SUNSET',
  date: TODAY,
  label: 'Tonight sunset',
  time: '21:10',
  badges: [{ type: 'DUST', label: 'Saharan dust', rarityRank: 2 }],
};

let callout;
let viewport;
beforeEach(() => {
  callout = setUpCallout(new Date('2026-06-15T10:00:00Z'));
  currentMap = callout.map;
});
afterEach(() => {
  callout.restore();
  resetViewport();
  currentMap = null;
});

async function mount(width, height, props = {}) {
  viewport = installViewport(width, height);
  await act(async () => {
    render(<MapCallout location={LOCATION} event={EVENT} rating={4} ratingKnown scoresKnown {...props} />);
  });
}

const card = () => screen.getByTestId('map-callout');
const more = () => screen.getByTestId('map-sheet-more');

describe('the compact place card', () => {
  it('holds the topics back for the full view, where they come first', async () => {
    await mount(382, 580);
    expect(card()).toHaveAttribute('data-compact');
    expect(screen.queryByText('Saharan dust')).toBeNull();
    act(() => { fireEvent.click(more()); });
    expect(screen.getByText('Saharan dust')).toBeInTheDocument();
  });

  it('keeps them in the first view of a taller phone', async () => {
    await mount(390, 844);
    expect(card()).not.toHaveAttribute('data-compact');
    expect(screen.getByText('Saharan dust')).toBeInTheDocument();
  });

  it('puts an icon with the same name and state beside close, in the head', async () => {
    await mount(382, 580);
    const head = screen.getByTestId('map-callout-head');
    expect(head).toContainElement(more());
    expect(more()).toHaveAccessibleName('More about this place');
    expect(more()).toHaveAttribute('aria-expanded', 'false');
    act(() => { fireEvent.click(more()); });
    expect(more()).toHaveAttribute('aria-expanded', 'true');
    expect(more()).toHaveAccessibleName('Less about this place');
  });

  it('follows the window across the line, keeping the full view', async () => {
    await mount(382, 580);
    act(() => { fireEvent.click(more()); });
    act(() => { viewport.resize(390, (notify) => act(notify), 844); });
    expect(card()).not.toHaveAttribute('data-compact');
    expect(card()).toHaveAttribute('data-view', 'full');
    expect(screen.getByTestId('map-callout-head')).not.toContainElement(more());
  });

  it('never drops focus to the page as the ⌄ moves between the head and the row', async () => {
    await mount(382, 580);
    act(() => { more().focus(); });
    await act(async () => { viewport.resize(390, (notify) => act(notify), 844); });
    expect(card()).toContainElement(document.activeElement);
    act(() => { more().focus(); });
    await act(async () => { viewport.resize(382, (notify) => act(notify), 580); });
    expect(card()).toContainElement(document.activeElement);
  });
});

describe('the sheet short of height', () => {
  it.each([
    ['a compact phone', 382, 580, true],
    ['the split shape', 673, 690, true],
    ['a taller phone', 390, 844, false],
  ])('says so for %s: %i x %i', async (_name, width, height, tight) => {
    await mount(width, height);
    expect(card().classList.contains('wf-psheet-tight')).toBe(tight);
  });
});

describe('a cut first view', () => {
  const original = Range.prototype.getClientRects;
  afterEach(() => {
    Range.prototype.getClientRects = original;
    vi.restoreAllMocks();
  });

  it('marks the why cut while more of it lies below, and clears it at the end of the scroll', async () => {
    let line = { top: 90, bottom: 111, height: 21 };
    Range.prototype.getClientRects = () => [line];
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
      return this.classList.contains('wf-psheet-first') ? { bottom: 100 } : {
        top: 80, bottom: 111, left: 0, right: 0, width: 0, height: 0,
      };
    });
    await mount(382, 580, {
      rating: 2,
      userRole: 'PRO_USER',
      scoreIndex: buildScoreIndex([{
        locationName: 'Bamburgh', date: TODAY, targetType: 'SUNSET', summary: 'Low cloud hides it.', goldenHourPotential: 90,
      }]),
    });
    const first = document.querySelector('.wf-psheet-first');
    const why = screen.getByTestId('map-callout-reason');
    act(() => { fireEvent.scroll(first); });
    expect(why).toHaveAttribute('data-cut');
    line = { top: 70, bottom: 91, height: 21 };
    act(() => { fireEvent.scroll(first); });
    expect(why).not.toHaveAttribute('data-cut');
  });
});

describe('focus aimed at the window pill', () => {
  function screenWith(pillFocusable) {
    document.body.innerHTML = `<div data-map-screen=""><button id="pill" ${pillFocusable ? '' : 'disabled'}></button>`
      + '<div class="wf-map-tab" tabindex="-1"></div></div>';
    return document.getElementById('pill');
  }

  it('lands on the pill where it can', () => {
    const pill = screenWith(true);
    focusPill(pill);
    expect(document.activeElement).toBe(pill);
  });

  it('lands on the map pane where the pill refuses it', () => {
    focusPill(screenWith(false));
    expect(document.activeElement).toHaveClass('wf-map-tab');
  });

  it('does nothing without a pill', () => {
    focusPill(null);
    expect(document.activeElement).toBe(document.body);
  });
});

describe('the picker row menus as the compact header drops the row', () => {
  function closedBy(width, height, place, open) {
    installViewport(width, height);
    const setOpenMapMenu = vi.fn();
    renderHook(() => useMapSheetReleases({
      isMobile: true,
      selectedLocationName: place,
      panelShown: true,
      askOffered: true,
      setOpenMapMenu,
      setOpenWarningId: () => {},
      setBestBetKey: () => {},
    }));
    return setOpenMapMenu.mock.calls.reduce((menu, [next]) => next(menu), open);
  }

  it.each(['pulldown', 'window'])('closes %s when a place is open on a short phone', async (menu) => {
    expect(closedBy(382, 580, 'Bamburgh', menu)).toBeNull();
  });

  it('leaves them alone on a taller phone', async () => {
    expect(closedBy(390, 844, 'Bamburgh', 'pulldown')).toBe('pulldown');
  });

  it('leaves them alone with no place open', async () => {
    expect(closedBy(382, 580, null, 'pulldown')).toBe('pulldown');
  });
});
