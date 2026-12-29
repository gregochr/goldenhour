import { refuseHiddenFocus } from './refuseHiddenFocus.js';
import { coverTheFrame } from './coverTheFrame.js';
import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { act, fireEvent } from '@testing-library/react';

vi.mock('leaflet', async () => (await import('./mapLabelsKit.js')).leafletMock());

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));

import MapLabels from './mapLabelsHost.jsx';
import {
  chips, isHidden as hidden, makeStubMap, renderLabels, setupFrameHarness, spot,
} from './mapLabelsKit.js';

/**
 * The stood-down PLACE labels as the label layer draws them (stood-down-place-labels-plan.md): the
 * WIRING suite, on the stubbed map and measured-box idiom `MapLabelsAsk.test.jsx` uses. The pure
 * candidate filter is `mapLabels.test.js`'s job; this file proves the host renders, gates, places
 * (last, never displacing) and reports a press.
 */

const h = setupFrameHarness();
afterEach(() => { currentMap = null; });

/** This suite's map: zoomed in past the place-label gate (12) unless the test says otherwise. */
const makeMap = (opts) => makeStubMap({ zoom: 12, ...opts });

const stoodPlace = (name, over = {}) => ({
  key: `@${name}`, name, lat: 55.0, lng: -1.4, reason: 'LOW_VISIBILITY', driveMinutes: 30, ...over,
});

const PICK = (rank) => ({
  rank, shortWindow: 'Sat AM', rating: 4, verdict: 'WORTH_IT', label: `Pick ${rank}`, selected: false,
});

const runFrames = () => h.frames.flush();

const mount = (props = {}) => renderLabels(h, <MapLabels spots={[]} {...props} />);
const stoods = () => [...document.querySelectorAll('[data-testid="map-label-stood"]')];
const SAME_POINT = () => ({ x: 80, y: 15 });

describe('a stood-down place label', () => {
  it('names the place, says "stood down · visibility", carries a hatch swatch and no star', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ stoodPlaces: [stoodPlace('Tynemouth')] });

    const [label] = stoods();
    expect(label).toHaveTextContent('Tynemouth');
    expect(label).toHaveTextContent('stood down · visibility');
    expect(label).toHaveAttribute('aria-label', 'Tynemouth, stood down: poor visibility');
    expect(label).toHaveClass('wf-maplab-chip', 'wf-maplab-stood');
    expect(label).toHaveClass('wf-plabel');
    expect(label).toHaveAttribute('data-mark', 'stood');
    expect(label.querySelector('.wf-plabel-mark')).toHaveAttribute('aria-hidden', 'true');
    expect(label.querySelector('.wf-maplab-chip-r')).toBeNull();
    expect(label.querySelector('.wf-maplab-chip-m')).toBeNull();
    expect(hidden(label)).toBe(false);
  });

  it.each([
    ['HIGH_CLOUD', 'stood down · cloud', 'Tynemouth, stood down: cloud'],
    ['PRECIPITATION', 'stood down · rain', 'Tynemouth, stood down: rain'],
    ['GENERIC', 'stood down', 'Tynemouth, stood down'],
    ['SOMETHING_NEW', 'stood down', 'Tynemouth, stood down'],
    [null, 'stood down', 'Tynemouth, stood down'],
  ])('reason %s reads "%s" (a generic or unknown cause names no cause)', async (reason, words, aria) => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ stoodPlaces: [stoodPlace('Tynemouth', { reason })] });

    const label = stoods()[0];
    expect(label.querySelector('.wf-maplab-stood-w').textContent).toBe(words);
    expect(label).toHaveAttribute('aria-label', aria);
  });

  it('reports a press as onSelect(name), and has no tooltip', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    const onSelect = vi.fn();
    await mount({ stoodPlaces: [stoodPlace('Tynemouth')], onSelect });

    fireEvent.pointerEnter(stoods()[0], { pointerType: 'mouse' });
    fireEvent.click(stoods()[0]);
    expect(onSelect).toHaveBeenCalledWith('Tynemouth');
    expect(document.querySelector('.wf-maplab-tip-n')).toBeNull();
  });

  it('appears at zoom 11.2 and not at 11.19 (the region stand-down label owns the zoomed-out map)', async () => {
    h.measure(60, 14);
    currentMap = makeMap({ zoom: 11.19 });
    const { unmount } = await mount({ stoodPlaces: [stoodPlace('Tynemouth')] });
    expect(stoods()).toHaveLength(0);
    unmount();
    document.body.innerHTML = '';

    currentMap = makeMap({ zoom: 11.2 });
    await mount({ stoodPlaces: [stoodPlace('Tynemouth')] });
    expect(stoods()).toHaveLength(1);
  });

  it('draws nothing for a place outside the map\'s bounds (the same unpadded test chips use)', async () => {
    h.measure(60, 14);
    currentMap = makeMap({ inView: false });
    await mount({ stoodPlaces: [stoodPlace('Tynemouth')] });
    expect(stoods()).toHaveLength(0);
  });

  it('on a phone-width frame reads "stood down" without the cause (the cause stays in the accessible name)', async () => {
    h.measure(60, 14);
    currentMap = makeMap({ size: { x: 390, y: 700 } });
    await mount({ stoodPlaces: [stoodPlace('Tynemouth')] });

    const label = stoods()[0];
    expect(label).toHaveAttribute('data-tiny', 'true');
    expect(label.querySelector('.wf-maplab-stood-w').textContent).toBe('stood down');
    expect(label).toHaveAttribute('aria-label', 'Tynemouth, stood down: poor visibility');
  });

  it('is not drawn twice for a place that already has a chip', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({
      spots: [spot('Tynemouth', 55.0, -1.4, { id: 1 })],
      stoodPlaces: [stoodPlace('Tynemouth', { key: '#1' })],
    });
    expect(stoods()).toHaveLength(0);
    expect(chips()).toHaveLength(1);
  });

  it('keeps the selected stood place labelled at zoom 10', async () => {
    h.measure(60, 14);
    currentMap = makeMap({ zoom: 10 });
    await mount({ stoodPlaces: [stoodPlace('Tynemouth'), stoodPlace('Seaham')], selectedName: 'Tynemouth' });
    expect(stoods()).toHaveLength(1);
    expect(stoods()[0]).toHaveAttribute('data-selected', 'true');
  });

  it('keeps the selected stood place as its stood label, marked selected, with no chip', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ stoodPlaces: [stoodPlace('Tynemouth')], selectedName: 'Tynemouth' });

    expect(stoods()[0]).toHaveAttribute('data-selected', 'true');
    expect(chips()).toHaveLength(0);
  });
});

describe('a stood-down place label never displaces anything', () => {
  it('loses the only free spot to a rated chip, even when the stood place is first on drive time', async () => {
    h.measure(150, 14);
    currentMap = makeMap({ size: { x: 160, y: 30 }, project: SAME_POINT });
    await mount({
      spots: [spot('Bamburgh', 55.6, -1.7, { rating: 5 })],
      stoodPlaces: [stoodPlace('Tynemouth', { driveMinutes: 1 })],
    });

    expect(hidden(chips()[0])).toBe(false);
    expect(hidden(stoods()[0])).toBe(true);
  });

  it('loses the only free spot to an Ask pick', async () => {
    h.measure(150, 14);
    currentMap = makeMap({ size: { x: 160, y: 30 }, project: SAME_POINT });
    await mount({
      spots: [{ ...spot('Whitby', 54.5, -0.6), askPick: PICK(1) }],
      stoodPlaces: [stoodPlace('Tynemouth')],
    });

    expect(hidden(chips()[0])).toBe(false);
    expect(hidden(stoods()[0])).toBe(true);
    expect(stoods()[0]).toHaveAttribute('data-ask', 'fade');
  });

  it('loses to the bare dot a pick falls back to', async () => {
    h.measure(150, 14);
    currentMap = makeMap({ size: { x: 160, y: 30 }, project: SAME_POINT });
    await mount({
      spots: [
        { ...spot('Whitby', 54.5, -0.6), askPick: PICK(1) },
        { ...spot('Saltburn', 54.58, -0.97), askPick: PICK(2) },
      ],
      stoodPlaces: [stoodPlace('Tynemouth')],
    });

    const second = chips().find((c) => c.dataset.askRank === '2');
    expect(second).toHaveAttribute('data-compact', 'true');
    expect(hidden(second)).toBe(false);
    expect(hidden(stoods()[0])).toBe(true);
  });

  it('is blocked by the phone peek sheet\'s bottomInset obstacle', async () => {
    h.measure(150, 14);
    currentMap = makeMap({ project: () => ({ x: 400, y: 450 }) });
    vi.spyOn(currentMap.container, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 800, height: 500,
    });
    await mount({ stoodPlaces: [stoodPlace('Tynemouth')], bottomInset: 470 });
    expect(hidden(stoods()[0])).toBe(true);
  });

  it('is placed when nothing is in the way (so the test above proves the obstacle)', async () => {
    h.measure(150, 14);
    currentMap = makeMap({ project: () => ({ x: 400, y: 450 }) });
    vi.spyOn(currentMap.container, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 800, height: 500,
    });
    await mount({ stoodPlaces: [stoodPlace('Tynemouth')], bottomInset: 0 });
    expect(hidden(stoods()[0])).toBe(false);
  });
});

describe('the density budget a stood-down place label shares with the chips', () => {
  const manyChips = (n) => Array.from({ length: n }, (_, i) => spot(`P${i}`, 55 + i * 0.001, -1.5, { id: i + 100 }));

  it('offers none when the budget-spending chips already use it all (35 at zoom 11.2)', async () => {
    h.measure(20, 8);
    currentMap = makeMap({ zoom: 11.2 });
    await mount({ spots: manyChips(35), stoodPlaces: [stoodPlace('Tynemouth')] });
    expect(stoods()).toHaveLength(0);
  });

  it('offers exactly the one left when 34 are used', async () => {
    h.measure(20, 8);
    currentMap = makeMap({ zoom: 11.2 });
    await mount({ spots: manyChips(34), stoodPlaces: [stoodPlace('Tynemouth'), stoodPlace('Seaham')] });
    expect(stoods()).toHaveLength(1);
    expect(stoods()[0]).toHaveTextContent('Tynemouth');
  });

  it('is not spent by a topic-ring place outside the slice (34 plain chips plus one ringed leaves one)', async () => {
    h.measure(20, 8);
    currentMap = makeMap({ zoom: 11.2 });
    await mount({
      spots: [...manyChips(34), spot('Marked', 55.5, -1.5, { id: 900, topicMarks: [{ type: 'MIST', name: 'Mist' }] })],
      stoodPlaces: [stoodPlace('Tynemouth')],
    });
    expect(stoods()).toHaveLength(1);
  });
});

describe('a focused stood-down label that the selection moves', () => {
  let restoreFocus;
  beforeEach(() => { restoreFocus = refuseHiddenFocus(); });
  afterEach(() => { restoreFocus(); });

  it('keeps focus when its callout closes and it goes back to its place', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    const places = ['Alnwick', 'Bamburgh', 'Craster'].map((name, i) => stoodPlace(name, { lng: -2 + i }));
    const { rerender } = await mount({ stoodPlaces: places, selectedName: 'Craster' });
    const [label] = stoods();
    act(() => { label.focus(); });

    await act(async () => { rerender(<MapLabels spots={[]} stoodPlaces={places} />); });
    await act(async () => { runFrames(); });

    expect(stoods().indexOf(label)).toBe(2);
    expect(document.activeElement).toBe(label);
  });
});

describe('MapLabels — the placement pass hides a stood label that has focus', () => {
  it('hands focus to the map rather than leaving it on a hidden button', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    currentMap.container.className = 'leaflet-container';
    currentMap.container.tabIndex = 0;
    const wrap = currentMap.container.parentElement;
    await mount({ spots: [], stoodPlaces: [stoodPlace('Alnmouth')] });
    await act(async () => { runFrames(); });
    const [label] = stoods();
    label.focus();
    expect(document.activeElement).toBe(label);

    coverTheFrame(wrap, currentMap.container);
    await act(async () => { for (const fn of currentMap.handlers.get('moveend')) fn(); });
    await act(async () => { runFrames(); });

    expect(hidden(label)).toBe(true);
    expect(document.activeElement).toBe(currentMap.container);
  });

  it('leaves a stood label that is still drawn holding its focus through a moveend', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    currentMap.container.className = 'leaflet-container';
    currentMap.container.tabIndex = 0;
    await mount({ spots: [], stoodPlaces: [stoodPlace('Alnmouth')] });
    await act(async () => { runFrames(); });
    const [label] = stoods();
    label.focus();

    await act(async () => { for (const fn of currentMap.handlers.get('moveend')) fn(); });
    await act(async () => { runFrames(); });

    expect(hidden(label)).toBe(false);
    expect(document.activeElement).toBe(label);
  });
});
