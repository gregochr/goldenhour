import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';

vi.mock('leaflet', async () => (await import('./mapLabelsKit.js')).leafletMock());

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));

import MapLabels from './mapLabelsHost.jsx';
import {
  chips, isHidden as hidden, makeStubMap as makeMap, renderLabels, setupFrameHarness, spot,
} from './mapLabelsKit.js';
import { multiRankLabel } from '../utils/askPickChip.js';
import { rampForKind } from '../utils/kindRamp.js';
import { rampFor } from '../utils/scoreRamp.js';
import { labelInNameResult } from './labelInNameCheck.js';

/**
 * Ask PhotoCast's picks as the label layer draws them (F3, plan §2.7) — the WIRING suite, on the same
 * stubbed map and measured-box idiom `MapLabels.test.jsx` uses. What a pick chip IS (the pick's own
 * window's facts, no tide, no tooltip), what it does (chooses the card), what the placer does for it
 * (first, then a bare rank circle, never nothing), and what happens to every other chip (fades).
 */

const h = setupFrameHarness();
afterEach(() => { currentMap = null; });

const PICK = (rank, over = {}) => ({
  rank,
  shortWindow: 'Sat AM',
  rating: 4,
  verdict: 'WORTH_IT',
  label: `Pick ${rank}, Whitby, Sat AM, Worth it, Saturday sunrise`,
  selected: false,
  eventType: 'SUNSET',
  ...over,
});

const BAMBURGH = spot('Bamburgh', 55.6, -1.7, { rating: 5 });
const WHITBY = spot('Whitby', 54.5, -0.6, { rating: 2, tideTier: 'match', tideState: 'HIGH', tideFitPhrase: 'HW at sunset' });
const SALTBURN = spot('Saltburn', 54.58, -0.97, { rating: 4 });

const runFrames = () => h.frames.flush();

const mount = (props = {}) => renderLabels(h, <MapLabels spots={[]} {...props} />);
const chipFor = (name) => chips().find((c) => c.textContent.includes(name) || c.getAttribute('aria-label')?.includes(name));

describe('a pick chip — built from the pick\'s own window', () => {
  it('draws the rank circle, the name, the short window and that window\'s rating, and carries data-ask="pick"', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ spots: [BAMBURGH, { ...WHITBY, askPick: PICK(1) }] });

    const chip = chips().find((c) => c.dataset.ask === 'pick');
    expect(chip).toHaveTextContent('1');
    expect(chip).toHaveTextContent('Whitby');
    expect(chip).toHaveTextContent('Sat AM');
    // The PICK window's 4, not the active window's 2 the spot itself carries: a mark, and no star figure.
    expect(chip).toHaveAttribute('data-rating', '4');
    expect(chip.querySelector('.wf-rmark')).toHaveAttribute('data-mark', 'worth-it');
    expect(chip.textContent).not.toContain('★');
  });

  it('names itself for a screen reader the way the card does: "Pick 1, Whitby, Sat AM, Worth it, Saturday sunrise"', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ spots: [{ ...WHITBY, askPick: PICK(1) }] });

    expect(screen.getByRole('button', { name: 'Pick 1, Whitby, Sat AM, Worth it, Saturday sunrise' })).toBeInTheDocument();
  });

  it('⚠️ carries no tide glyph, no tide attribute and no tooltip, even on a coastal spot with a served tide fact', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ spots: [{ ...WHITBY, askPick: PICK(1) }] });
    const chip = chips()[0];

    expect(chip).not.toHaveAttribute('data-tide');
    expect(chip.querySelector('[data-testid="map-label-chip-tide"]')).toBeNull();
    fireEvent.pointerEnter(chip, { pointerType: 'mouse' });
    expect(screen.queryByTestId('map-label-tip')).toBeNull();
  });

  it('(control) the SAME coastal spot as an ordinary chip does carry the tide glyph and attribute', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ spots: [WHITBY] });

    expect(chips()[0]).toHaveAttribute('data-tide', 'match');
    expect(chips()[0].querySelector('[data-testid="map-label-chip-tide"]')).not.toBeNull();
  });

  it.each([[5, 'standout'], [4, 'worth-it'], [3, 'maybe'], [2, 'poor']])(
    'marks a %i with its own shape, in the ramp’s colour, and prints no figure',
    async (rating, mark) => {
      h.measure(60, 14);
      currentMap = makeMap();
      await mount({ spots: [{ ...WHITBY, askPick: PICK(1, { rating }) }] });

      const svg = chips()[0].querySelector('.wf-rmark');
      expect(svg).toHaveAttribute('data-mark', mark);
      expect(svg.style.color).not.toBe('');
      expect(chips()[0].querySelector('em')).toBeNull();
    },
  );

  it.each([['ASTRO', 'worth-it'], ['AURORA', 'standout']])(
    'marks a night pick’s 5 by its own kind (%s is %s), and prints no figure',
    async (eventType, shape) => {
      h.measure(60, 14);
      currentMap = makeMap();
      await mount({ spots: [{ ...WHITBY, askPick: PICK(1, { rating: 5, eventType, shortWindow: 'Sat night' }) }] });

      expect(chips()[0].querySelector('.wf-rmark')).toHaveAttribute('data-mark', shape);
      expect(chips()[0].querySelector('em')).toBeNull();
      expect(chips()[0].textContent).not.toContain('★');
    },
  );

  // The labels are handed the ON-SCREEN window's ramp; a pick is often on another window.
  it.each([
    ['an aurora pick on a sunset window', 'AURORA', 'SUNSET', rampForKind('AURORA', 'dark').hex(4)],
    ['a sunset pick on an aurora window', 'SUNSET', 'AURORA', rampFor('dark').hex(4)],
  ])('colours %s from the pick’s own ramp', async (_name, pickType, shown, colour) => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({
      spots: [{ ...WHITBY, askPick: PICK(1, { eventType: pickType }) }],
      eventType: shown,
      rampHex: rampForKind(shown, 'dark').hex,
    });

    const expected = document.createElement('span');
    expected.style.color = colour;
    expect(chips()[0].querySelector('.wf-rmark').style.color).toBe(expected.style.color);
  });

  it('draws no rating when the pick\'s slot had none (the card says "Not scored")', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ spots: [{ ...WHITBY, askPick: PICK(1, { rating: null }) }] });

    expect(chips()[0].querySelector('em')).toBeNull();
    expect(chips()[0].querySelector('.wf-rmark')).toBeNull();
    expect(chips()[0]).not.toHaveAttribute('data-rating');
  });

  it('marks the chosen pick (aria-current and data-ask-selected)', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ spots: [{ ...WHITBY, askPick: PICK(1, { selected: true }) }] });

    expect(chips()[0]).toHaveAttribute('data-ask-selected', 'true');
    expect(chips()[0]).toHaveAttribute('aria-current', 'true');
  });

  it('a hover that is resting on a chip when it BECOMES a pick does not leave a tooltip hanging', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    const view = await mount({ spots: [WHITBY] });
    fireEvent.pointerEnter(chips()[0], { pointerType: 'mouse' });
    expect(screen.getByTestId('map-label-tip')).toBeInTheDocument();

    await act(async () => { view.rerender(<MapLabels spots={[{ ...WHITBY, askPick: PICK(1) }]} />); });
    await act(async () => { runFrames(); });

    expect(screen.queryByTestId('map-label-tip')).toBeNull();
  });
});

describe('the DOM order of the chips is their tab order', () => {
  it('⚠️ picks come first, in RANK order — choosing one does not reorder them', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    const spots = (selected) => [
      BAMBURGH,
      { ...WHITBY, askPick: PICK(2, { selected: selected === 2 }) },
      { ...SALTBURN, askPick: PICK(1, { selected: selected === 1 }) },
    ];
    const view = await mount({ spots: spots(null) });
    const order = () => chips().map((c) => c.dataset.askRank ?? 'other');
    expect(order()).toEqual(['1', '2', 'other']);

    await act(async () => { view.rerender(<MapLabels spots={spots(2)} />); });
    await act(async () => { runFrames(); });

    expect(order()).toEqual(['1', '2', 'other']);
  });
});

describe('every other chip steps back, and only while picks are on the map', () => {
  it('marks the rest data-ask="fade", and no chip at all without a pick', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    const view = await mount({ spots: [BAMBURGH, { ...WHITBY, askPick: PICK(1) }] });
    expect(chipFor('Bamburgh')).toHaveAttribute('data-ask', 'fade');
    expect(chips().find((c) => c.dataset.ask === 'pick')).toBeDefined();

    await act(async () => { view.rerender(<MapLabels spots={[BAMBURGH, WHITBY]} />); });
    await act(async () => { runFrames(); });

    expect(chips().every((c) => !c.hasAttribute('data-ask'))).toBe(true);
  });
});

describe('choosing a pick from the map', () => {
  it('a pick chip calls onSelectAskPick with its RANK, and never onSelect', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    const onSelect = vi.fn();
    const onSelectAskPick = vi.fn();
    await mount({ spots: [BAMBURGH, { ...WHITBY, askPick: PICK(3) }], onSelect, onSelectAskPick });

    fireEvent.click(chips().find((c) => c.dataset.ask === 'pick'));

    expect(onSelectAskPick).toHaveBeenCalledWith(3);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('an ordinary chip still selects its location, as it always did', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    const onSelect = vi.fn();
    const onSelectAskPick = vi.fn();
    await mount({ spots: [BAMBURGH, { ...WHITBY, askPick: PICK(1) }], onSelect, onSelectAskPick });

    fireEvent.click(chipFor('Bamburgh'));

    expect(onSelect).toHaveBeenCalledWith('Bamburgh');
    expect(onSelectAskPick).not.toHaveBeenCalled();
  });

  it('⚠️ takes focus itself on a press that did not give it (Safari, iOS), so Escape still reaches the pane', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ spots: [{ ...WHITBY, askPick: PICK(1) }], onSelectAskPick: vi.fn() });
    const chip = chips().find((c) => c.dataset.askRank === '1');
    chip.blur();
    expect(document.activeElement).not.toBe(chip);

    fireEvent.click(chip);

    expect(document.activeElement).toBe(chip);
  });

  it('⚠️ focus stays on the pick chip across the press and the selection it causes — never <body>', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    const onSelectAskPick = vi.fn();
    const view = await mount({
      spots: [{ ...WHITBY, askPick: PICK(1) }, { ...SALTBURN, askPick: PICK(2) }], onSelectAskPick,
    });
    const chip = chips().find((c) => c.dataset.askRank === '1');
    chip.focus();
    fireEvent.click(chip);

    // The answer re-renders with the chosen pick marked and the map repaints (a camera move would).
    await act(async () => {
      view.rerender(
        <MapLabels
          spots={[{ ...WHITBY, askPick: PICK(1, { selected: true }) }, { ...SALTBURN, askPick: PICK(2) }]}
          onSelectAskPick={onSelectAskPick}
        />,
      );
    });
    await act(async () => { currentMap.fire('moveend'); });
    await act(async () => { runFrames(); });

    const after = chips().find((c) => c.dataset.askRank === '1');
    expect(after).toBe(chip);
    expect(document.activeElement).toBe(chip);
    expect(after).toHaveAttribute('data-ask-selected', 'true');
  });
});

describe('the label budget never costs the answer a pick', () => {
  // Every spot projects to ONE point in a frame with room for one chip only: 160 × 30, labels 150 × 14.
  const SAME_POINT = () => ({ x: 80, y: 15 });

  it('places the pick FIRST even when a better-rated chip would otherwise win the only free spot', async () => {
    h.measure(150, 14);
    currentMap = makeMap({ size: { x: 160, y: 30 }, project: SAME_POINT });
    await mount({ spots: [BAMBURGH, { ...WHITBY, askPick: PICK(1) }] });

    expect(hidden(chipFor('Whitby'))).toBe(false);
    expect(hidden(chipFor('Bamburgh'))).toBe(true);
  });

  it('⚠️ a pick the placer cannot fit falls back to its bare rank circle, shown on its own point — never dropped', async () => {
    h.measure(150, 14);
    currentMap = makeMap({ size: { x: 160, y: 30 }, project: SAME_POINT });
    await mount({ spots: [{ ...WHITBY, askPick: PICK(1) }, { ...SALTBURN, askPick: PICK(2) }] });

    const second = chips().find((c) => c.dataset.askRank === '2');
    expect(second).toHaveAttribute('data-compact', 'true');
    expect(hidden(second)).toBe(false);
    expect(second.style.left).not.toBe('');
    // ...and the pick that fitted is the chip, not a circle.
    expect(chips().find((c) => c.dataset.askRank === '1')).not.toHaveAttribute('data-compact');
  });

  it('puts the bare circle on the nearest clear air when there is some (the ladder, not the last resort)', async () => {
    // A 790px label cannot fit anywhere on an 800px frame from x = 780 (every rung of the ladder runs off
    // one edge); a 25px circle can.
    h.measure(790, 14);
    currentMap = makeMap({ size: { x: 800, y: 500 }, project: () => ({ x: 780, y: 250 }) });
    await mount({ spots: [{ ...WHITBY, askPick: PICK(1) }] });

    const chip = chips()[0];
    expect(chip).toHaveAttribute('data-compact', 'true');
    expect(chip.style.left).toBe(`${780 - 12.5}px`);
    expect(chip.style.top).toBe(`${250 - 12.5}px`);
  });

  it('a pick whose point is outside the frame has nowhere to be drawn and is left out', async () => {
    h.measure(150, 14);
    currentMap = makeMap({ project: () => ({ x: -400, y: 250 }) });
    await mount({ spots: [{ ...WHITBY, askPick: PICK(1) }] });

    expect(hidden(chips()[0])).toBe(true);
  });
});

describe('a place that won more than one pick (a ranking follow-up)', () => {
  const TWO = (over = {}) => PICK(1, {
    ranks: [1, 2],
    selectedRank: null,
    label: 'Ask picks 1 and 2: Pick 1, Whitby, Saturday sunrise, Worth it; Pick 2, Whitby, Saturday sunset, Maybe',
    ...over,
  });

  it('is ONE chip, its badge carrying every rank in order ("1·2"), named for both picks', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ spots: [BAMBURGH, { ...WHITBY, askPick: TWO() }] });

    const picked = chips().filter((c) => c.dataset.ask === 'pick');
    expect(picked).toHaveLength(1);
    expect(picked[0].querySelector('.wf-maplab-pick-rk')).toHaveTextContent(/^1·2$/);
    expect(picked[0].querySelector('.wf-maplab-pick-rk')).toHaveAttribute('data-multi', 'true');
    expect(picked[0]).toHaveAttribute('data-ask-ranks', '1,2');
    expect(screen.getByRole('button', { name: /^Ask picks 1 and 2: / })).toBe(picked[0]);
  });

  it('is data-ask="pick" and selected when EITHER of its picks is the chosen one', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ spots: [{ ...WHITBY, askPick: TWO({ selected: true, selectedRank: 2 }) }] });

    const chip = chips().find((c) => c.dataset.ask === 'pick');
    expect(chip).toHaveAttribute('data-ask-selected', 'true');
    expect(chip).toHaveAttribute('aria-current', 'true');
  });

  it('a press moves through its picks: the lowest first, then the next, then round to the first', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    const onSelectAskPick = vi.fn();
    const spotWith = (selectedRank) => [{
      ...WHITBY, askPick: TWO({ selected: selectedRank !== null, selectedRank }),
    }];
    const view = await mount({ spots: spotWith(null), onSelectAskPick });

    fireEvent.click(chips().find((c) => c.dataset.ask === 'pick'));
    await act(async () => { view.rerender(<MapLabels spots={spotWith(1)} onSelectAskPick={onSelectAskPick} />); });
    fireEvent.click(chips().find((c) => c.dataset.ask === 'pick'));
    await act(async () => { view.rerender(<MapLabels spots={spotWith(2)} onSelectAskPick={onSelectAskPick} />); });
    fireEvent.click(chips().find((c) => c.dataset.ask === 'pick'));

    expect(onSelectAskPick.mock.calls.map(([rank]) => rank)).toEqual([1, 2, 1]);
  });

  it('a single-pick chip is exactly what it was: a plain rank, no multi mark, and its press chooses that rank', async () => {
    h.measure(60, 14);
    currentMap = makeMap();
    const onSelectAskPick = vi.fn();
    await mount({ spots: [{ ...WHITBY, askPick: PICK(3) }], onSelectAskPick });

    const chip = chips().find((c) => c.dataset.ask === 'pick');
    expect(chip.querySelector('.wf-maplab-pick-rk')).toHaveTextContent(/^3$/);
    expect(chip.querySelector('.wf-maplab-pick-rk')).not.toHaveAttribute('data-multi');
    expect(chip).not.toHaveAttribute('data-ask-ranks');
    fireEvent.click(chip);
    expect(onSelectAskPick).toHaveBeenCalledExactlyOnceWith(3);
  });
});

describe('a pick chip — label in name (WCAG 2.5.3, axe\'s own rule)', () => {
  it.each([
    ['a rated pick', PICK(1)],
    ['an unrated pick (no star)', PICK(1, { rating: null, verdict: 'AWAITING', label: 'Pick 1, Whitby, Sat AM, Saturday sunrise' })],
    ['a night pick', PICK(1, { eventType: 'ASTRO', shortWindow: 'Sat night', label: 'Pick 1, Whitby, Sat night, Worth it, Tonight astro' })],
    ['a chosen pick', PICK(1, { selected: true })],
    ['a multi-rank pick', PICK(1, {
      ranks: [1, 2],
      selectedRank: null,
      label: multiRankLabel({ ranks: [1, 2], shortWindow: 'Sat AM', rating: 4 }, 'Whitby', ['Pick 1, a', 'Pick 2, b']),
    })],
  ])('passes: %s', async (_name, askPick) => {
    h.measure(60, 14);
    currentMap = makeMap();
    await mount({ spots: [{ ...WHITBY, askPick }] });
    const chip = chips().find((c) => c.dataset.ask === 'pick');
    expect(await labelInNameResult(chip)).toEqual({ violations: 0, passes: 1, incomplete: 0 });
  });

  it('names a multi-rank chip with its ranks, place, window and rating first', () => {
    expect(multiRankLabel({ ranks: [1, 2], shortWindow: 'Sat AM', rating: 5 }, 'Whitby', ['Pick 1, x', 'Pick 2, y']))
      .toBe('Ask picks 1, 2, Whitby, Sat AM, Worth it, Standout: Pick 1, x; Pick 2, y');
    expect(multiRankLabel({ ranks: [1, 2], shortWindow: null, rating: null }, 'Whitby', ['a']))
      .toBe('Ask picks 1, 2, Whitby: a');
  });
});
