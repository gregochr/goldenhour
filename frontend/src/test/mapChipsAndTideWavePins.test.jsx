/** Pins for MapTopicChips and TideWave, written before their split (frontend-debt-plan.md, batch V1). */
import React, { StrictMode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import MapTopicChips from '../components/map/MapTopicChips.jsx';
import TideWave from '../components/map/TideWave.jsx';
import { attrsOf, outlineOf } from './domPins.js';

const chip = (type, name, extra = {}) => ({ type, name, label: `${name}, 4 places`, ...extra });
const TIDE = chip('KING_TIDE', 'King tide', { light: { align: 'HW', text: 'HW on the light' } });
const SPRING = chip('SPRING_TIDE', 'Spring tide', { light: { align: 'MID', text: 'mid tide' } });
const MIST = chip('MIST', 'Mist');
const LOCKED = ['KING_TIDE', 'SPRING_TIDE'];
const CHIPS = [TIDE, SPRING, MIST];

const chipEl = (type) => screen.getByTestId(`wf-topic-chip-${type}`);

/** The attributes every chip carries, whatever its kind. */
const common = (type, name) => ({
  type: 'button',
  class: 'wf-tch',
  'aria-label': name,
  title: name,
  'data-testid': `wf-topic-chip-${type}`,
  'data-topic-type': type,
});

const lockedAttrs = (name) => ({
  ...common('KING_TIDE', name),
  'aria-haspopup': 'dialog',
  'aria-expanded': 'false',
  'data-tide-door': '',
  'data-locked': 'true',
});

afterEach(cleanup);

describe('MapTopicChips: every chip kind, attribute for attribute', () => {
  const draw = (props) => render(<MapTopicChips chips={CHIPS} onToggle={vi.fn()} {...props} />);

  it.each([
    ['off', { selectedTypes: [] }, 'false', {}],
    ['on', { selectedTypes: ['MIST'] }, 'true', { 'data-selected': 'true' }],
  ])('a plain chip %s', (_, props, pressed, extra) => {
    draw(props);
    expect(attrsOf(chipEl('MIST'))).toEqual({ ...common('MIST', 'Mist, 4 places'), 'aria-pressed': pressed, ...extra });
  });

  it('a locked chip is a door, never pressed even when its type is in the selection', () => {
    draw({ lockedTopicTypes: LOCKED, selectedTypes: ['KING_TIDE'] });
    expect(attrsOf(chipEl('KING_TIDE'))).toEqual(lockedAttrs('King tide, 4 places, Pro'));
  });

  it('an open door with a popover id names it', () => {
    draw({ lockedTopicTypes: LOCKED, upsellOpen: true, upsellId: 'door-1' });
    expect(attrsOf(chipEl('KING_TIDE'))).toEqual({
      ...lockedAttrs('King tide, 4 places, Pro'), 'aria-expanded': 'true', 'aria-controls': 'door-1',
    });
  });

  it('the phone door has no dialog popup, and a disabled door says why in its name', () => {
    draw({ lockedTopicTypes: LOCKED, doorPopup: false, doorDisabled: true, layout: 'column' });
    const expected = lockedAttrs('King tide, 4 places, Pro, no coastal spot in view');
    delete expected['aria-haspopup'];
    expect(attrsOf(chipEl('KING_TIDE'))).toEqual({ ...expected, 'aria-disabled': 'true' });
  });

  it('a disabled door does not touch the unlocked chips', () => {
    draw({ lockedTopicTypes: LOCKED, doorDisabled: true });
    expect(attrsOf(chipEl('MIST'))).toEqual({ ...common('MIST', 'Mist, 4 places'), 'aria-pressed': 'false' });
  });

  it('row words: separators, the name, the HW mark only for high water, the Pro pill only when locked', () => {
    draw({ lockedTopicTypes: ['KING_TIDE'] });
    expect(outlineOf(chipEl('KING_TIDE'))).toEqual([
      'wf-tch-ico', '" "', 'wf-tch-n', '" "', 'wf-topic-light', 'wf-topic-pro-KING_TIDE',
    ]);
    expect(outlineOf(chipEl('SPRING_TIDE'))).toEqual(['wf-tch-ico', '" "', 'wf-tch-n', '" "']);
    expect(chipEl('KING_TIDE').textContent).toBe(' King tide HW on the lightPro');
  });

  it('a column chip is the icon alone', () => {
    draw({ layout: 'column', lockedTopicTypes: ['KING_TIDE'] });
    expect(outlineOf(chipEl('KING_TIDE'))).toEqual(['wf-tch-ico']);
  });

  it('presses: a plain chip is called with its type alone, a locked one with its element too', () => {
    const onToggle = vi.fn();
    render(<MapTopicChips chips={CHIPS} onToggle={onToggle} lockedTopicTypes={['KING_TIDE']} />);
    fireEvent.click(chipEl('MIST'));
    fireEvent.click(chipEl('KING_TIDE'));
    expect(onToggle.mock.calls).toEqual([['MIST'], ['KING_TIDE', chipEl('KING_TIDE')]]);
    expect(onToggle.mock.calls[0]).toHaveLength(1);
  });
});

describe('MapTopicChips: node identity and focus', () => {
  const view = (props) => (
    <StrictMode>
      <button type="button" data-testid="elsewhere">elsewhere</button>
      <MapTopicChips chips={CHIPS} onToggle={vi.fn()} {...props} />
    </StrictMode>
  );

  it('keeps the group and every button across selection, lock, popover and layout changes', () => {
    const { rerender } = render(view({}));
    const before = [screen.getByRole('group'), chipEl('KING_TIDE'), chipEl('SPRING_TIDE'), chipEl('MIST')];
    const now = () => [screen.getByRole('group'), chipEl('KING_TIDE'), chipEl('SPRING_TIDE'), chipEl('MIST')];
    [{ selectedTypes: ['MIST'] }, { lockedTopicTypes: LOCKED, upsellOpen: true }, { layout: 'column' }, {}]
      .forEach((props) => {
        rerender(view(props));
        now().forEach((node, i) => expect(node).toBe(before[i]));
      });
  });

  it('keeps a chip\'s button when the chips before it leave', () => {
    const { rerender } = render(view({}));
    const mist = chipEl('MIST');
    rerender(view({ chips: [MIST] }));
    expect(chipEl('MIST')).toBe(mist);
  });

  it('a focused chip that leaves hands focus to the group', () => {
    const { rerender } = render(view({}));
    act(() => chipEl('MIST').focus());
    rerender(view({ chips: [TIDE] }));
    expect(document.activeElement).toBe(screen.getByRole('group'));
  });

  it('a chip that stays keeps focus through a rerender', () => {
    const { rerender } = render(view({}));
    act(() => chipEl('MIST').focus());
    rerender(view({ chips: [MIST], selectedTypes: ['MIST'] }));
    expect(document.activeElement).toBe(chipEl('MIST'));
  });

  it('with the whole row gone, focus goes to the fallback once', () => {
    const fallbackFocus = vi.fn();
    const { rerender } = render(view({ fallbackFocus }));
    act(() => chipEl('MIST').focus());
    rerender(view({ fallbackFocus, chips: [] }));
    rerender(view({ fallbackFocus, chips: [] }));
    expect(fallbackFocus).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('focus that moved on is not stolen back', () => {
    const fallbackFocus = vi.fn();
    const { rerender } = render(view({ fallbackFocus }));
    act(() => chipEl('MIST').focus());
    act(() => screen.getByTestId('elsewhere').focus());
    rerender(view({ fallbackFocus, chips: [] }));
    expect(document.activeElement).toBe(screen.getByTestId('elsewhere'));
    expect(fallbackFocus).not.toHaveBeenCalled();
  });

  it('a chip in another row of chips is not this one\'s to park', () => {
    const fallbackFocus = vi.fn();
    const two = (chips) => (
      <>
        <MapTopicChips chips={chips} onToggle={vi.fn()} fallbackFocus={fallbackFocus} />
        <MapTopicChips chips={[chip('SNOW', 'Snow')]} onToggle={vi.fn()} />
      </>
    );
    const { rerender } = render(two(CHIPS));
    act(() => chipEl('SNOW').focus());
    rerender(two([]));
    expect(document.activeElement).toBe(chipEl('SNOW'));
    expect(fallbackFocus).not.toHaveBeenCalled();
  });
});

describe('TideWave: every shortfall and state', () => {
  const UP = 'M17.5 6.8V1.2M15.4 3.3L17.5 1.2L19.6 3.3';
  const DOWN = 'M17.5 1.2V6.8M15.4 4.7L17.5 6.8L19.6 4.7';
  const H = 'M16.2 2.1V6.4M18.9 2.1V6.4M16.2 4.2H18.9';
  const M = 'M16.1 6.4V2.1L17.55 4.6L19 2.1V6.4';
  const L = 'M16.5 2.1V6.4H18.9';
  const WAVE = 'M0.6 5.6C3 5.6 3 2.4 5.4 2.4S7.8 5.6 10.2 5.6 12.6 2.4 13.4 2.4';
  const svgOf = (props) => render(<TideWave {...props} />).container.firstChild;
  const second = (d, width, letter) => ({
    d, fill: 'none', stroke: 'currentColor', 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    ...(letter ? { 'data-letter': letter } : {}),
  });

  it.each([
    [{}, null],
    [{ shortfall: 'HIGHER' }, second(UP, '1.4')],
    [{ shortfall: 'LOWER' }, second(DOWN, '1.4')],
    [{ state: 'HIGH' }, second(H, '1.2', 'H')],
    [{ state: 'MID' }, second(M, '1.2', 'M')],
    [{ state: 'LOW' }, second(L, '1.2', 'L')],
    [{ shortfall: 'HIGHER', state: 'HIGH' }, second(UP, '1.4')],
    [{ shortfall: 'LOWER', state: 'LOW' }, second(DOWN, '1.4')],
    [{ shortfall: 'SIDEWAYS' }, null],
  ])('%j', (props, mark) => {
    const svg = svgOf(props);
    const wide = mark != null;
    expect(attrsOf(svg)).toEqual({
      ...(wide ? { 'data-wide': 'true' } : {}),
      viewBox: wide ? '0 0 21 8' : '0 0 14 8',
      width: wide ? '21' : '14',
      height: '8',
      'aria-hidden': 'true',
    });
    expect(Array.from(svg.children, attrsOf)).toEqual([
      { d: WAVE, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round' },
      ...(wide ? [mark] : []),
    ]);
  });

  it('passes the class, test id and tier through', () => {
    const svg = svgOf({ className: 'c', testId: 't', tier: 'miss' });
    expect(attrsOf(svg)).toMatchObject({ class: 'c', 'data-testid': 't', 'data-tier': 'miss' });
  });

  it('keeps the svg and both paths when the mark changes', () => {
    const { container, rerender } = render(<TideWave shortfall="HIGHER" />);
    const nodes = [container.firstChild, ...container.firstChild.children];
    rerender(<TideWave state="LOW" />);
    [container.firstChild, ...container.firstChild.children].forEach((node, i) => expect(node).toBe(nodes[i]));
  });
});
